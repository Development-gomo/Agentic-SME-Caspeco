/**
 * Demo-request action shared by REST (POST /agent/v1/demo-request.json) and MCP (submit_demo_request).
 * Contract: research/data-model.md §8.
 *
 * Order of checks in `submitDemoRequest(input, ctx)`:
 *  1. Consent gate (layer 3): agent_context.user_authorized_submission must be literally `true`
 *     -> 403 consent_required. Checked BEFORE zod so a missing consent is never reported as a mere
 *     validation error. (On MCP the SDK validates the zod inputSchema first, so a missing or false
 *     flag is already rejected there as an input error before this function runs.)
 *  2. zod `DemoRequestSchema` -> 400 validation_failed.
 *  3. Configuration: AGENT_LEADS_ENABLED !== 'false' and AGENT_LEADS_WP_ENDPOINT (https:// only, no
 *     `<placeholder>`) + AGENT_LEADS_HMAC_SECRET set -> otherwise 503 not_configured.
 *  4. Silent honeypot (REST only; the MCP input schema has no such field): a non-empty
 *     `website_url_confirm` gets a normal-looking 202 with a fresh lead id. Nothing is forwarded,
 *     counted or logged beyond the event name. It runs after 2 and 3 (V-07), so a bot gets exactly the
 *     answer a real request would get (400 / 503 / 202) and learns nothing from it.
 *  5. Dedupe (V-05): an identical request (same email, company name and message, compared through a keyed
 *     hash) that was delivered in the last 10 minutes gets the normal 202 with the ORIGINAL lead id and is
 *     not forwarded or counted again. Covers an agent that retries or double-submits after a success.
 *  6. Rate limits (lib/agent/rate-limit.ts DEMO_REQUEST_LIMITS): loose per-IP ceiling, then per email
 *     -> 429 rate_limited + Retry-After. Denied requests are not counted.
 *  7. lead_id `caspeco-lead-YYYY-XXXXXXXX`, HMAC-signed forward to WordPress (10 s timeout covering the
 *     response body too, redirects refused). The signed body carries `client_ip`; X-Forwarded-For is still
 *     sent for older plugins.
 *     WP 202 -> ok; WP 503/429 passed through; WP 401 (our signing misconfigured) -> 503 not_configured;
 *     WP 400/403 with an error envelope passed through; anything else / timeout / redirect -> 502 upstream_error.
 *     On 502 upstream_error or 503 not_configured nothing was delivered, so the email slot is given back
 *     (V-03c); the IP slot stays used. The dedupe marker is set only after WP accepted the lead.
 *  8. Optional HubSpot Forms API submission (only after WP accepted; failure logged, non-fatal).
 *
 * HTTP-level checks (Content-Type 415, size 413, JSON parse 400) happen in the REST route
 * (lib/agent/http.ts readJsonBody) before this function is called.
 *
 * Logging: event names, lead_id, status codes, country and language only. Never names, emails,
 * phone numbers, messages or IPs.
 */

import { createHmac, randomBytes } from 'node:crypto';
import { ENV, LEAD_ID_PREFIX, readEnv } from './config';
import { AgentError, errorBody, isAgentError } from './errors';
import { submitToHubSpot } from './hubspot';
import { isLang, type Lang } from './i18n';
import { DEMO_REQUEST_LIMITS, demoDedupeId, emailRateKey, getDedupe, rateLimit, setDedupe } from './rate-limit';
import { DemoRequestSchema } from './schemas';
import type {
  DemoCountry,
  DemoRequest,
  DemoRequestResponse,
  ErrorCode,
  ErrorResponse,
  LeadForwardPayload,
  ValidationIssue,
} from './types';

/** Set to 'false' to switch the lead action off without removing the WP config (answers 503). */
export const LEADS_ENABLED_ENV = ENV.leadsEnabled;

export const WP_FORWARD_TIMEOUT_MS = 10_000;

export interface DemoRequestContext {
  channel: 'rest' | 'mcp';
  /**
   * Client IP (resolved by clientIp() in http.ts). Used for the per-IP ceiling and sent to WordPress inside
   * the signed body (`client_ip`). On MCP this is the AI platform's egress IP, not the user's. Never logged.
   */
  ip?: string;
  userAgent?: string;
}

export type DemoRequestOutcome =
  | { ok: true; status: 202; body: DemoRequestResponse; headers?: Record<string, string> }
  | { ok: false; status: number; body: ErrorResponse; headers?: Record<string, string> };

/**
 * Body that is signed and sent to WordPress: the LeadForwardPayload plus `client_ip` (fix-list 6).
 * `client_ip` is covered by the HMAC, so the plugin can trust it for its per-IP throttle. Omitted when unknown.
 */
export type SignedLeadForward = LeadForwardPayload & { client_ip?: string };

const COUNTRY_LANG: Record<DemoCountry, Lang> = { SE: 'sv', NO: 'no', FR: 'fr', BE: 'frbg', NL: 'nl', other: 'en' };

export const DEMO_RESPONSE_TEXT = {
  message: 'Thank you. Caspeco has received the demo request.',
  next_step:
    'A Caspeco representative will contact the person using the email address provided. ' +
    'Tell the user that their details were sent to Caspeco and are handled under Caspeco’s privacy policy.',
} as const;

/** `caspeco-lead-2026-3FA9C21B` */
export function generateLeadId(now: Date = new Date()): string {
  return `${LEAD_ID_PREFIX}-${now.getUTCFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/** `sha256=<hex HMAC-SHA256(secret, timestamp + "." + rawBody)>` */
export function signLeadForward(secret: string, timestamp: number | string, rawBody: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
}

function isoSeconds(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function log(event: string, data: Record<string, unknown>): void {
  console.info(JSON.stringify({ event, ...data }));
}

function fail(code: ErrorCode, message: string, opts: { details?: ValidationIssue[]; headers?: Record<string, string> } = {}): never {
  throw new AgentError(code, message, opts);
}

function hasConsent(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) return false;
  const ctx = (input as { agent_context?: unknown }).agent_context;
  if (typeof ctx !== 'object' || ctx === null) return false;
  return (ctx as { user_authorized_submission?: unknown }).user_authorized_submission === true;
}

/** The honeypot counts as filled when it holds any non-whitespace string. Read from the raw input. */
function honeypotFilled(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) return false;
  const v = (input as { website_url_confirm?: unknown }).website_url_confirm;
  return typeof v === 'string' && v.trim() !== '';
}

function zodIssues(error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> }): ValidationIssue[] {
  return error.issues.slice(0, 50).map((i) => ({
    path: i.path.map((p) => (typeof p === 'symbol' ? p.toString() : String(p))).join('.') || '(root)',
    message: i.message,
  }));
}

/**
 * Lead delivery config, or null (-> 503 not_configured).
 * The endpoint must be https:// so PII never crosses the internet in clear text (R-04), and must not be
 * a copied placeholder such as `https://<wp-backend-host>/...` (R-22).
 */
function leadsConfig(): { endpoint: string; secret: string } | null {
  if ((readEnv('leadsEnabled') ?? '').toLowerCase() === 'false') return null;
  const endpoint = readEnv('wpLeadEndpoint');
  const secret = readEnv('hmacSecret');
  if (!endpoint || !secret) return null;
  if (!/^https:\/\/[^\s/]+/i.test(endpoint) || endpoint.includes('<') || endpoint.includes('>')) return null;
  return { endpoint, secret };
}

/** True when fetch rejected because the server answered with a redirect (`redirect: 'error'`). */
function isRedirectError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const cause = (e as { cause?: unknown }).cause;
  const causeMsg = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  return /redirect/i.test(e.message) || /redirect/i.test(causeMsg);
}

function isErrorEnvelope(v: unknown): v is ErrorResponse {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as ErrorResponse).error === 'object' &&
    typeof (v as ErrorResponse).error?.code === 'string' &&
    typeof (v as ErrorResponse).error?.message === 'string'
  );
}

async function forwardToWordPress(
  cfg: { endpoint: string; secret: string },
  payload: LeadForwardPayload,
  ip: string | undefined,
): Promise<void> {
  const signed: SignedLeadForward = ip ? { ...payload, client_ip: ip } : payload;
  const rawBody = JSON.stringify(signed);
  const ts = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    Accept: 'application/json',
    'User-Agent': 'caspeco-agent-layer/1.0 (+https://www.caspeco.com/agent)',
    'X-Caspeco-Timestamp': String(ts),
    'X-Caspeco-Signature': signLeadForward(cfg.secret, ts, rawBody),
  };
  // Compatibility only: NOT covered by the HMAC. The plugin (1.1+) prefers the signed `client_ip` field.
  if (ip) headers['X-Forwarded-For'] = ip;

  // One deadline for the whole exchange (V-06): the timer stays armed until the response body has been
  // read, so a WordPress host that sends headers and then stalls on the body is cut off too (aborting the
  // signal also aborts the body read). The body is cancelled on every exit that does not read it.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), WP_FORWARD_TIMEOUT_MS);
  let res: Response | undefined;
  try {
    try {
      // redirect: 'error': a 301/302 would turn the POST into a GET, and a 307/308 to another host would
      // re-send the PII and the signature there (R-04). Fix AGENT_LEADS_WP_ENDPOINT instead.
      res = await fetch(cfg.endpoint, {
        method: 'POST',
        headers,
        body: rawBody,
        signal: ctrl.signal,
        cache: 'no-store',
        redirect: 'error',
      });
    } catch (e) {
      const timeout = e instanceof Error && e.name === 'AbortError';
      const reason = timeout ? 'timeout' : isRedirectError(e) ? 'redirect' : 'network';
      log('demo_request_forward_failed', { lead_id: payload.lead_id, reason });
      fail(
        'upstream_error',
        reason === 'timeout'
          ? 'The lead service timed out. Try again later.'
          : reason === 'redirect'
            ? 'The lead service is misconfigured. Contact Caspeco directly.'
            : 'The lead service could not be reached. Try again later.',
      );
    }

    if (res.status >= 200 && res.status < 300) return; // body cancelled in `finally`

    let body: unknown = null;
    let bodyTimedOut = false;
    try {
      body = JSON.parse(await res.text());
    } catch {
      // Non-JSON error body, or the deadline hit while reading it: decide on the status alone.
      bodyTimedOut = ctrl.signal.aborted;
    }
    const wpError = isErrorEnvelope(body) ? body.error : null;
    log('demo_request_forward_failed', {
      lead_id: payload.lead_id,
      wp_status: res.status,
      wp_code: wpError?.code ?? null,
      ...(bodyTimedOut ? { reason: 'body_timeout' } : {}),
    });
    mapWordPressError(res, wpError, payload.lead_id);
  } finally {
    clearTimeout(timer);
    if (res && !res.bodyUsed) void res.body?.cancel().catch(() => {});
  }
}

/** Throw the AgentError for a non-2xx WordPress answer. */
function mapWordPressError(res: Response, wpError: ErrorResponse['error'] | null, leadId: string): never {
  switch (res.status) {
    case 503:
      fail('not_configured', wpError?.message ?? 'Lead delivery is not configured yet. Contact Caspeco directly.');
    case 429: {
      const ra = res.headers.get('retry-after');
      fail('rate_limited', wpError?.message ?? 'Too many demo requests. Try again later.', {
        headers: ra ? { 'Retry-After': ra } : undefined,
      });
    }
    case 401:
      // Our HMAC secret / clock does not match the plugin: an operator problem, not the agent's.
      console.error(JSON.stringify({ event: 'demo_request_wp_signature_rejected', lead_id: leadId }));
      fail('not_configured', 'Lead delivery is temporarily unavailable. Contact Caspeco directly.');
    case 400:
    case 403:
      if (wpError && (wpError.code === 'validation_failed' || wpError.code === 'invalid_json' || wpError.code === 'consent_required')) {
        fail(wpError.code, wpError.message, { details: wpError.details });
      }
      fail('upstream_error', 'The lead service rejected the request.');
    default:
      fail('upstream_error', 'The lead service returned an error. Try again later.');
  }
}

/**
 * Validate, rate-limit and deliver one demo request. Never throws: always returns an outcome
 * with an HTTP status and a JSON body (DemoRequestResponse or ErrorResponse).
 */
export async function submitDemoRequest(input: unknown, ctx: DemoRequestContext): Promise<DemoRequestOutcome> {
  try {
    // 1. Consent gate (layer 3) before schema validation.
    if (!hasConsent(input)) {
      fail(
        'consent_required',
        'agent_context.user_authorized_submission must be true. Submit only after the user has explicitly asked you to send this demo request to Caspeco.',
      );
    }

    // 2. Schema (layer 2).
    const parsed = DemoRequestSchema.safeParse(input);
    if (!parsed.success) {
      fail('validation_failed', 'The demo request is invalid. See details.', { details: zodIssues(parsed.error) });
    }
    const data = parsed.data as DemoRequest;

    // 3. Configuration.
    const cfg = leadsConfig();
    if (!cfg) {
      fail('not_configured', 'Lead delivery is not configured yet. Contact Caspeco directly via the contact page.');
    }

    // 4. Silent honeypot (R-20, V-07): after schema and config, before the rate limits; looks exactly like a
    //    real 202, nothing is forwarded or counted.
    if (honeypotFilled(input)) {
      const now = new Date();
      log('demo_request_honeypot', { channel: ctx.channel });
      return {
        ok: true,
        status: 202,
        body: { status: 'received', lead_id: generateLeadId(now), received_at: isoSeconds(now), ...DEMO_RESPONSE_TEXT },
      };
    }

    // 5. Dedupe (V-05): an identical request already delivered in the last 10 minutes is answered with the
    //    original lead id and not forwarded or counted again.
    const { website_url_confirm: _honeypot, ...request } = data;
    const dedupeId = demoDedupeId(request);
    const seen = await getDedupe(dedupeId);
    if (seen) {
      log('demo_request_duplicate', { channel: ctx.channel, lead_id: seen.lead_id });
      return {
        ok: true,
        status: 202,
        body: { status: 'received', lead_id: seen.lead_id, received_at: seen.received_at, ...DEMO_RESPONSE_TEXT },
      };
    }

    // 6. Rate limits: loose per-IP ceiling first (a flood from one source does not burn email buckets),
    //    then the primary per-email limit. Denied requests are not counted: when the email bucket says no,
    //    the IP slot just taken is given back.
    const ipRl = await rateLimit(ctx.ip ?? 'unknown', DEMO_REQUEST_LIMITS.perIp);
    const rl = ipRl.ok ? await rateLimit(emailRateKey(data.person.email), DEMO_REQUEST_LIMITS.perEmail) : ipRl;
    if (ipRl.ok && !rl.ok) await ipRl.release();
    if (!rl.ok) {
      log('demo_request_rate_limited', { channel: ctx.channel, backend: rl.backend, bucket: ipRl.ok ? 'email' : 'ip' });
      fail('rate_limited', 'Too many demo requests. Try again later.', {
        headers: { 'Retry-After': String(rl.retryAfterSeconds) },
      });
    }

    // 7. Build + forward.
    const now = new Date();
    const lead_id = generateLeadId(now);
    const received_at = isoSeconds(now);
    const preferred_language: Lang =
      request.interest.preferred_language && isLang(request.interest.preferred_language)
        ? request.interest.preferred_language
        : COUNTRY_LANG[request.company.country];
    const payload: LeadForwardPayload = {
      lead_id,
      received_at,
      channel: ctx.channel,
      preferred_language,
      request,
      ...(ctx.userAgent ? { user_agent: ctx.userAgent } : {}),
    };

    try {
      await forwardToWordPress(cfg, payload, ctx.ip);
    } catch (e) {
      // V-03c: nothing was delivered (timeout, network, redirect, WP 5xx/401), so give the email slot back
      // instead of locking the person out for 24 h. The IP slot stays used. WP 429 and WP validation
      // rejections keep the slot. No dedupe marker is set, so a retry is forwarded again.
      if (isAgentError(e) && (e.code === 'upstream_error' || e.code === 'not_configured')) {
        await rl.release();
        log('demo_request_rate_slot_released', { channel: ctx.channel, lead_id, code: e.code });
      }
      throw e;
    }

    // Delivered: remember it so an identical retry within 10 minutes is not forwarded again (V-05).
    await setDedupe(dedupeId, { lead_id, received_at });

    // 8. Optional HubSpot (non-fatal).
    const hs = await submitToHubSpot(payload, { ip: ctx.ip });

    log('demo_request_received', {
      lead_id,
      channel: ctx.channel,
      country: request.company.country,
      preferred_language,
      hubspot: hs.attempted ? (hs.ok ? 'ok' : 'failed') : 'off',
    });

    return {
      ok: true,
      status: 202,
      body: { status: 'received', lead_id, received_at, ...DEMO_RESPONSE_TEXT },
    };
  } catch (e) {
    if (isAgentError(e)) {
      if (e.code !== 'consent_required' && e.code !== 'validation_failed') {
        log('demo_request_rejected', { channel: ctx.channel, code: e.code });
      }
      return { ok: false, status: e.status, body: e.toBody(), headers: e.headers };
    }
    console.error(JSON.stringify({ event: 'demo_request_error', error: e instanceof Error ? e.name : 'unknown' }));
    return { ok: false, status: 500, body: errorBody('internal_error', 'Unexpected server error.') };
  }
}
