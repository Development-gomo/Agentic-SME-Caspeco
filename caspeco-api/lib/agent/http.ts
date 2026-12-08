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
 * Web-standard Request/Response; Node.js runtime (clientIp() validates with node:net). Also the client IP
 * (clientIp, behind www.caspeco.com's rewrite) and its off-by-default diagnostics.
 */

import { isIP } from 'node:net';
import {
  CACHE_CONTROL_ERROR,
  CACHE_CONTROL_NO_STORE,
  CACHE_CONTROL_PUBLIC,
  CORS_HEADERS,
  LINK_HEADER,
  LIMITS,
  isVercel,
  readClientIpHeader,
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

type HasHeaders = Request | { headers: Headers };

/**
 * Client-IP headers, in order, when AGENT_CLIENT_IP_HEADER is unset. This app runs as its own Vercel
 * project behind www.caspeco.com's rewrite, so on Vercel `x-vercel-forwarded-for` comes first.
 */
const VERCEL_IP_HEADERS: readonly string[] = ['x-vercel-forwarded-for', 'x-forwarded-for', 'x-real-ip'];
const DEFAULT_IP_HEADERS: readonly string[] = ['x-forwarded-for', 'x-real-ip'];
/** Shown by the diagnostics only (never trusted unless named in AGENT_CLIENT_IP_HEADER). */
const DIAGNOSTIC_EXTRA_HEADERS: readonly string[] = ['forwarded', 'cf-connecting-ip', 'true-client-ip'];

/**
 * First comma-separated entry of a header value as a bare IP address, or undefined when it is not one.
 * Strips `[v6]`, `[v6]:port` and `v4:port` forms; everything else must pass node:net isIP() unchanged.
 */
export function parseIpEntry(value: string): string | undefined {
  let v = value.split(',')[0]?.trim() ?? '';
  if (v === '' || v.length > 64) return undefined;
  const v6 = /^\[([0-9A-Fa-f:.]+)\](?::\d{1,5})?$/.exec(v);
  const v4 = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/.exec(v);
  if (v6) v = v6[1] ?? '';
  else if (v4) v = v4[1] ?? '';
  return isIP(v) ? v : undefined;
}

/** `ip` (undefined when unknown) and `source`: the header it came from, 'none' or 'invalid-config'. */
export interface ClientIpInfo {
  ip: string | undefined;
  source: string;
}

/**
 * Original client IP and the header it came from.
 * - AGENT_CLIENT_IP_HEADER set: only that header is trusted (an invalid header name trusts nothing).
 * - else on Vercel: x-vercel-forwarded-for, then x-forwarded-for, then x-real-ip.
 * - else: x-forwarded-for, then x-real-ip.
 * Per header the first comma entry is taken; a value that is not an IP address moves on to the next header.
 * Never logged.
 */
export function clientIpInfo(req: HasHeaders): ClientIpInfo {
  const setting = readClientIpHeader();
  if (setting.mode === 'invalid') return { ip: undefined, source: 'invalid-config' };
  const names = setting.mode === 'header' ? [setting.name] : isVercel() ? VERCEL_IP_HEADERS : DEFAULT_IP_HEADERS;
  for (const name of names) {
    const raw = req.headers.get(name);
    if (!raw) continue;
    const ip = parseIpEntry(raw);
    if (ip) return { ip, source: name };
  }
  return { ip: undefined, source: 'none' };
}

/** Original client IP (see clientIpInfo), undefined when unknown; callers use 'unknown' as the rate-limit key. */
export function clientIp(req: HasHeaders): string | undefined {
  return clientIpInfo(req).ip;
}

/**
 * Response headers for the off-by-default IP diagnostics (GET /mcp with a valid AGENT_DIAGNOSTICS_TOKEN):
 * the IP clientIp() picks, its source header, and the raw values of every candidate header as compact JSON
 * (null = absent; each value cut to 200 printable ASCII chars). Callers must check the token first; never log.
 */
export function clientIpDiagnosticHeaders(req: HasHeaders): Record<string, string> {
  const { ip, source } = clientIpInfo(req);
  const setting = readClientIpHeader();
  const names = new Set<string>([...VERCEL_IP_HEADERS, ...DIAGNOSTIC_EXTRA_HEADERS]);
  if (setting.mode === 'header') names.add(setting.name);
  const raw: Record<string, string | null> = {};
  for (const name of names) {
    const v = req.headers.get(name);
    raw[name] = v === null ? null : v.replace(/[^\x20-\x7e]/g, '?').slice(0, 200);
  }
  return {
    'X-Agent-Client-IP': ip ?? 'unknown',
    'X-Agent-Client-IP-Source': source,
    'X-Agent-Diag-Headers': JSON.stringify(raw),
  };
}

export function userAgent(req: Request | { headers: Headers }): string | undefined {
  const ua = req.headers.get('user-agent');
  return ua ? ua.slice(0, 300) : undefined;
}
