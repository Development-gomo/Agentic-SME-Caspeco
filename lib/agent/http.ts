/**
 * HTTP helpers for the /agent/v1 route handlers (and /mcp): JSON/text responses with the
 * contract headers, the error envelope, OPTIONS/405 handlers, query parsing and a body size guard.
 *
 * Headers on every JSON response (research/data-model.md §6):
 *   Content-Type: application/json; charset=utf-8
 *   Cache-Control: CACHE_CONTROL_PUBLIC (GET) | CACHE_CONTROL_ERROR (4xx answers to GET, R-19)
 *                  | no-store (POST, POST errors and 5xx)
 *   CORS_HEADERS, Link: LINK_HEADER, Content-Language: BCP47[lang] (omitted for 'all')
 *
 * Web-standard Request/Response only (works with Next 15 and 16 route handlers).
 */

import {
  CACHE_CONTROL_ERROR,
  CACHE_CONTROL_NO_STORE,
  CACHE_CONTROL_PUBLIC,
  CORS_HEADERS,
  LINK_HEADER,
  LIMITS,
  type ErrorCode,
} from './config';
import { AgentError, errorBody, isAgentError } from './errors';
import { BCP47, LANGS, isLang, parseLang, type LangOrAll } from './i18n';
import type { ValidationIssue } from './types';

/** 'public' = long CDN cache, 'error' = short CDN cache (4xx to GET), 'no-store' = never cached. */
export type CacheMode = 'public' | 'error' | 'no-store';

const CACHE_VALUE: Record<CacheMode, string> = {
  public: CACHE_CONTROL_PUBLIC,
  error: CACHE_CONTROL_ERROR,
  'no-store': CACHE_CONTROL_NO_STORE,
};

/**
 * Cache mode for an error envelope: a caller's 'public' becomes 'error' (s-maxage=60) for 4xx and
 * 'no-store' for 5xx, so a 404 for an item added later, or a transient 503, is not cached for hours.
 */
function errorCacheMode(status: number, cache: CacheMode): CacheMode {
  if (cache !== 'public') return cache;
  return status >= 500 ? 'no-store' : 'error';
}

export interface ResponseOptions {
  status?: number;
  /** Adds Content-Language when a single language. */
  lang?: LangOrAll;
  cache?: CacheMode;
  headers?: Record<string, string>;
}

function baseHeaders(cache: CacheMode, lang?: LangOrAll): Record<string, string> {
  const h: Record<string, string> = {
    ...CORS_HEADERS,
    'Cache-Control': CACHE_VALUE[cache],
    Link: LINK_HEADER,
    'X-Content-Type-Options': 'nosniff',
  };
  if (lang && isLang(lang)) h['Content-Language'] = BCP47[lang];
  return h;
}

/** JSON response with all contract headers. Pretty-printed (agents and humans read these). */
export function jsonResponse(body: unknown, opts: ResponseOptions = {}): Response {
  const { status = 200, lang, cache = 'public', headers = {} } = opts;
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...baseHeaders(cache, lang),
      ...headers,
    },
  });
}

/** Text response (llms.txt, ai.txt, ...) with CORS + cache headers. */
export function textResponse(
  body: string,
  opts: ResponseOptions & { contentType?: string } = {},
): Response {
  const { status = 200, lang, cache = 'public', headers = {}, contentType = 'text/plain; charset=utf-8' } = opts;
  return new Response(body, {
    status,
    headers: { 'Content-Type': contentType, ...baseHeaders(cache, lang), ...headers },
  });
}

/** Error envelope response. GET errors get a short public cache (4xx) or no-store (5xx); POST callers pass cache: 'no-store'. */
export function errorResponse(
  code: ErrorCode,
  message: string,
  opts: { details?: ValidationIssue[]; headers?: Record<string, string>; cache?: CacheMode } = {},
): Response {
  const err = new AgentError(code, message, { details: opts.details });
  return jsonResponse(err.toBody(), {
    status: err.status,
    cache: errorCacheMode(err.status, opts.cache ?? 'public'),
    headers: opts.headers,
  });
}

/** Convert any thrown value into an error response. Unknown errors -> 500 (message not leaked). */
export function toErrorResponse(e: unknown, cache: CacheMode = 'public'): Response {
  if (isAgentError(e)) {
    return jsonResponse(e.toBody(), { status: e.status, cache: errorCacheMode(e.status, cache), headers: e.headers });
  }
  console.error(
    JSON.stringify({ event: 'agent_api_error', error: e instanceof Error ? e.name + ': ' + e.message : 'unknown' }),
  );
  return jsonResponse(errorBody('internal_error', 'Unexpected server error.'), { status: 500, cache: 'no-store' });
}

/** Wrap a route handler so thrown AgentErrors become envelopes. */
export function withErrors<A extends unknown[]>(
  fn: (...args: A) => Response | Promise<Response>,
  cache: CacheMode = 'public',
): (...args: A) => Promise<Response> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (e) {
      return toErrorResponse(e, cache);
    }
  };
}

/** 204 preflight answer. */
export function optionsResponse(allow: readonly string[] = ['GET', 'OPTIONS']): Response {
  return new Response(null, {
    status: 204,
    headers: { ...CORS_HEADERS, Allow: allow.join(', '), 'Cache-Control': CACHE_CONTROL_PUBLIC },
  });
}

/** 405 with `Allow` header. */
export function methodNotAllowed(allow: readonly string[] = ['GET', 'OPTIONS'], hint?: string): Response {
  return errorResponse('method_not_allowed', hint ?? `Method not allowed. Allowed: ${allow.join(', ')}.`, {
    headers: { Allow: allow.join(', ') },
    cache: 'no-store',
  });
}

/** Handler pair for routes that only serve GET: `export const { OPTIONS, POST, PUT, PATCH, DELETE } = readOnlyMethodHandlers();` */
export function readOnlyMethodHandlers() {
  const notAllowed = async () => methodNotAllowed(['GET', 'OPTIONS']);
  return {
    OPTIONS: async () => optionsResponse(['GET', 'OPTIONS']),
    POST: notAllowed,
    PUT: notAllowed,
    PATCH: notAllowed,
    DELETE: notAllowed,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Query parsing                                                                               */
/* ------------------------------------------------------------------------------------------ */

export function searchParamsOf(req: Request): URLSearchParams {
  return new URL(req.url).searchParams;
}

/** `lang` query param -> LangOrAll. Throws 400 invalid_lang. */
export function parseLangParam(sp: URLSearchParams): LangOrAll {
  const raw = sp.get('lang');
  const lang = parseLang(raw);
  if (lang === null) {
    throw new AgentError(
      'invalid_lang',
      `Unsupported lang '${String(raw).slice(0, 40)}'. Use one of: ${[...LANGS, 'all'].join(', ')}.`,
    );
  }
  return lang;
}

/** Boolean query flag: true only for 'true' or '1' (data-model §4). */
export function parseBoolParam(sp: URLSearchParams, name: string): boolean {
  const v = sp.get(name);
  return v === 'true' || v === '1';
}

/** Optional non-empty trimmed string param (max 200 chars). */
export function parseStringParam(sp: URLSearchParams, name: string, max = 200): string | undefined {
  const v = sp.get(name);
  if (v == null) return undefined;
  const t = v.trim();
  if (t === '') return undefined;
  if (t.length > max) throw new AgentError('invalid_parameter', `Parameter '${name}' is too long (max ${max}).`);
  return t;
}

/** Optional integer param. Throws 400 invalid_parameter for non-integers. Range checks happen in data.ts. */
export function parseIntParam(sp: URLSearchParams, name: string): number | undefined {
  const v = sp.get(name);
  if (v == null || v.trim() === '') return undefined;
  if (!/^-?\d+$/.test(v.trim())) {
    throw new AgentError('invalid_parameter', `Parameter '${name}' must be an integer.`);
  }
  return Number.parseInt(v.trim(), 10);
}

/** Comma-separated list param ('a,b' -> ['a','b']), empty -> undefined. */
export function parseListParam(sp: URLSearchParams, name: string): string[] | undefined {
  const all = sp.getAll(name).flatMap((v) => v.split(','));
  const out = all.map((s) => s.trim()).filter(Boolean);
  return out.length ? out : undefined;
}

/* ------------------------------------------------------------------------------------------ */
/* Request body                                                                                */
/* ------------------------------------------------------------------------------------------ */

/**
 * Read a JSON body with Content-Type and size guards.
 * 415 unsupported_media_type, 413 payload_too_large, 400 invalid_json.
 */
export async function readJsonBody(
  req: Request,
  maxBytes: number = LIMITS.demoRequestMaxBytes,
): Promise<{ raw: string; data: unknown }> {
  const ct = (req.headers.get('content-type') || '').toLowerCase();
  if (!/^application\/(?:[a-z0-9.+-]+\+)?json\b/.test(ct.trim())) {
    throw new AgentError('unsupported_media_type', "Content-Type must be 'application/json'.");
  }
  const declared = Number(req.headers.get('content-length') || '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new AgentError('payload_too_large', `Request body exceeds ${maxBytes} bytes.`);
  }
  const raw = await readTextCapped(req, maxBytes);
  try {
    return { raw, data: JSON.parse(raw) as unknown };
  } catch {
    throw new AgentError('invalid_json', 'Request body is not valid JSON.');
  }
}

async function readTextCapped(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        throw new AgentError('payload_too_large', `Request body exceeds ${maxBytes} bytes.`);
      }
      chunks.push(value);
    }
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(buf);
}

/* ------------------------------------------------------------------------------------------ */
/* Client info                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/** Original client IP on Vercel: first x-forwarded-for entry, else x-real-ip. Never logged. */
export function clientIp(req: Request | { headers: Headers }): string | undefined {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get('x-real-ip')?.trim();
  return real || undefined;
}

export function userAgent(req: Request | { headers: Headers }): string | undefined {
  const ua = req.headers.get('user-agent');
  return ua ? ua.slice(0, 300) : undefined;
}
