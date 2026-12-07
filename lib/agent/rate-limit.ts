/**
 * Rate limiting for the demo-request action (REST + MCP).
 *
 * Two buckets per request (see DEMO_REQUEST_LIMITS, R-03):
 * - primary, per person: a keyed hash of the lower-cased email, 2 requests per 24 hours. This is the
 *   real control: MCP calls arrive from the AI platform's shared egress IPs, and one abuser can rotate
 *   IPs, but abuse is always aimed at a target email.
 * - secondary, per client IP: a loose ceiling of 30 requests per 10 minutes, so one source cannot flood
 *   many different addresses. Loose on purpose, because many ChatGPT/Claude users share one egress IP.
 * The WordPress plugin applies the same two limits again on its side.
 *
 * Algorithm (both backends): the weighted two-window sliding window of `@upstash/ratelimit`'s
 * `slidingWindow`. A request is allowed when previous * (1 - elapsed) + current + 1 <= limit, where
 * `elapsed` is the fraction of the current fixed window that has passed.
 * - Only allowed requests are counted (V-03a): a denied request does not increment, so a client that keeps
 *   retrying while limited does not extend its own lock-out.
 * - `retryAfterSeconds` is computed from the same weights (V-03b): waiting that long makes the next request
 *   pass (unless other requests used the slot in the meantime).
 * - An allowed result carries `release()`, which hands the slot back (V-03c: the demo request releases the
 *   email slot when the WordPress forward fails, so nobody is locked out for 24 h with no lead delivered).
 *
 * - If `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set (or Vercel KV's
 *   `KV_REST_API_URL` + `KV_REST_API_TOKEN`), the counters are kept in Upstash Redis through its REST API
 *   (`/pipeline`) with plain `fetch`; the check-and-count step is one small Lua script (EVAL), so it is
 *   atomic. NO npm dependency (an optional dynamic import of an uninstalled package breaks bundling/output
 *   tracing, so we do not use one).
 * - Otherwise (or if Redis fails): the same algorithm in memory, per serverless instance.
 *   Instances do not share memory, so this only slows down abuse; the WP plugin also throttles per IP.
 *
 * The same store also keeps the demo-request dedupe markers (V-05, `getDedupe` / `setDedupe`): a keyed hash
 * of the request's email, company name and message, mapped to the lead id, for 10 minutes.
 *
 * Keys are pseudonymised before storage with HMAC-SHA256 keyed by AGENT_RATE_LIMIT_SALT (or, if that is
 * unset, AGENT_LEADS_HMAC_SECRET), truncated to 128 bits (R-12). A plain hash of an IPv4 address or an
 * email can be reversed by brute force; the keyed hash cannot without the key. Raw IPs and emails never
 * reach Redis or logs. Rotating the key resets all counters (harmless).
 */

import { createHmac, randomBytes } from 'node:crypto';
import { readEnv } from './config';

export interface RateLimitResult {
  ok: boolean;
  limit: number;
  remaining: number;
  /** Seconds until a retry can succeed (for `Retry-After`). 0 when ok. */
  retryAfterSeconds: number;
  backend: 'upstash' | 'memory';
  /**
   * Hand the counted slot back (decrement). A no-op when the request was denied (nothing was counted).
   * Never throws. Call it at most once.
   */
  release: () => Promise<void>;
}

export interface RateLimitOptions {
  /** Max requests per window. */
  limit: number;
  windowMs: number;
  /** Namespace, e.g. 'demo'. */
  prefix: string;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Demo-request limits. Change the numbers here; the WordPress plugin has the same defaults
 * (class-rest.php RATE_LIMIT_EMAIL / RATE_WINDOW_EMAIL / RATE_LIMIT_IP / RATE_WINDOW_IP, overridable
 * with filters). Documented in docs/SECURITY-AND-PRIVACY.md section 3.
 */
export const DEMO_REQUEST_LIMITS = {
  /** Per lower-cased email address: 2 requests per 24 hours. */
  perEmail: { limit: 2, windowMs: 24 * HOUR_MS, prefix: 'demo-email' },
  /** Per client IP: 30 requests per 10 minutes (loose ceiling; AI platforms share egress IPs). */
  perIp: { limit: 30, windowMs: 10 * MINUTE_MS, prefix: 'demo-ip' },
} as const satisfies Record<string, RateLimitOptions>;

/** @deprecated Use DEMO_REQUEST_LIMITS.perIp (kept so older imports compile). */
export const DEMO_REQUEST_RATE_LIMIT: RateLimitOptions = DEMO_REQUEST_LIMITS.perIp;

/** Normalise an email for the per-email bucket: trimmed and lower-cased. */
export function emailRateKey(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Key for the HMAC. Without AGENT_RATE_LIMIT_SALT and AGENT_LEADS_HMAC_SECRET a random per-process key is
 * used: still private, but counters are then not shared across instances through Redis. In practice the
 * demo request only reaches the limiter when the HMAC secret is set (otherwise it answers 503 first).
 */
let processKey: string | undefined;
function hashSecret(): string {
  const configured = readEnv('rateLimitSalt') ?? readEnv('hmacSecret');
  if (configured) return configured;
  processKey ??= randomBytes(32).toString('hex');
  return processKey;
}

/** HMAC-SHA256(salt, namespace + key), hex, truncated to 128 bits. */
function hashKey(prefix: string, key: string): string {
  return createHmac('sha256', hashSecret()).update(`${prefix}:${key}`).digest('hex').slice(0, 32);
}

function upstashEnv(): { url: string; token: string } | null {
  const url = readEnv('upstashUrl') ?? readEnv('kvUrl');
  const token = readEnv('upstashToken') ?? readEnv('kvToken');
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

/* ------------------------------------------------------------------------------------------ */
/* Sliding-window maths (shared by both backends)                                              */
/* ------------------------------------------------------------------------------------------ */

interface WindowState {
  /** Index of the current fixed window: floor(now / windowMs). */
  window: number;
  /** Count in the current window, before this request. */
  current: number;
  /** Count in the previous window. */
  previous: number;
}

function windowOf(now: number, opts: RateLimitOptions): number {
  return Math.floor(now / opts.windowMs);
}

/** Weight of the previous window: 1 - elapsed fraction of the current window. */
function previousWeight(window: number, opts: RateLimitOptions, now: number): number {
  return 1 - (now - window * opts.windowMs) / opts.windowMs;
}

/** Weighted count before this request: previous * (1 - elapsed) + current. */
function weightedCount(s: WindowState, opts: RateLimitOptions, now: number): number {
  return s.previous * previousWeight(s.window, opts, now) + s.current;
}

/**
 * Seconds until one more request fits (V-03b), assuming no other request is counted meanwhile.
 * - Still in this window: previous * (1 - e) + current + 1 <= limit  =>  e >= 1 - (limit - 1 - current) / previous.
 * - Otherwise in the next window, where this window's count becomes `previous` and `current` is 0:
 *   current * (1 - e) + 1 <= limit  =>  e >= 1 - (limit - 1) / current.
 * Rounded up to whole seconds with 1 ms of margin, minimum 1.
 */
function retryAfter(s: WindowState, opts: RateLimitOptions, now: number): number {
  const start = s.window * opts.windowMs;
  const room = opts.limit - 1;
  let at: number;
  if (room - s.current >= 0 && s.previous > 0) {
    at = start + Math.max(0, 1 - (room - s.current) / s.previous) * opts.windowMs;
  } else {
    const next = start + opts.windowMs;
    at = s.current > 0 ? next + Math.max(0, 1 - room / s.current) * opts.windowMs : next;
  }
  return Math.max(1, Math.ceil((at - now + 1) / 1000));
}

function result(
  ok: boolean,
  s: WindowState,
  opts: RateLimitOptions,
  now: number,
  backend: RateLimitResult['backend'],
  release: () => Promise<void>,
): RateLimitResult {
  // `s` is the state before this request; an allowed request adds 1.
  const used = weightedCount(s, opts, now) + (ok ? 1 : 0);
  return {
    ok,
    limit: opts.limit,
    remaining: Math.max(0, Math.floor(opts.limit - used)),
    retryAfterSeconds: ok ? 0 : retryAfter(s, opts, now),
    backend,
    release: ok ? release : async () => {},
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Upstash (REST)                                                                              */
/* ------------------------------------------------------------------------------------------ */

const UPSTASH_TIMEOUT_MS = 2000;

/**
 * KEYS[1] current window, KEYS[2] previous window; ARGV[1] limit, ARGV[2] weight of the previous window
 * (1 - elapsed), ARGV[3] TTL in ms. Increments only when the request fits (V-03a).
 * Returns {allowed, current, previous}, with `current` counted before this request.
 */
const SLIDING_WINDOW_LUA = [
  "local cur = tonumber(redis.call('GET', KEYS[1]) or '0')",
  "local prev = tonumber(redis.call('GET', KEYS[2]) or '0')",
  'if prev * tonumber(ARGV[2]) + cur + 1 > tonumber(ARGV[1]) then',
  '  return {0, cur, prev}',
  'end',
  "redis.call('INCR', KEYS[1])",
  "redis.call('PEXPIRE', KEYS[1], ARGV[3])",
  'return {1, cur, prev}',
].join('\n');

/** KEYS[1] window key. Decrements only while the counter is above 0 (never creates or negates a key). */
const RELEASE_LUA = [
  "local cur = tonumber(redis.call('GET', KEYS[1]) or '0')",
  'if cur > 0 then',
  "  return redis.call('DECR', KEYS[1])",
  'end',
  'return 0',
].join('\n');

/** Run commands through Upstash's REST `/pipeline`. Throws on HTTP, timeout or command errors. */
async function upstash(env: { url: string; token: string }, commands: string[][]): Promise<unknown[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTASH_TIMEOUT_MS);
  try {
    const res = await fetch(`${env.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new Error(`upstash status ${res.status}`);
    }
    const out = (await res.json()) as Array<{ result?: unknown; error?: string }>;
    if (!Array.isArray(out) || out.some((r) => r && r.error)) throw new Error('upstash pipeline error');
    return out.map((r) => r?.result);
  } finally {
    clearTimeout(timer);
  }
}

function warnBackend(op: string, e: unknown): void {
  console.warn(
    JSON.stringify({ event: 'rate_limit_backend_error', backend: 'upstash', op, error: e instanceof Error ? e.message : 'unknown' }),
  );
}

const rlKey = (opts: RateLimitOptions, id: string, window: number) => `caspeco:rl:${opts.prefix}:${id}:${window}`;

async function upstashLimit(
  env: { url: string; token: string },
  id: string,
  opts: RateLimitOptions,
  now: number,
): Promise<RateLimitResult> {
  const window = windowOf(now, opts);
  const curKey = rlKey(opts, id, window);
  const prevKey = rlKey(opts, id, window - 1);
  const weight = previousWeight(window, opts, now);
  const [out] = await upstash(env, [
    ['EVAL', SLIDING_WINDOW_LUA, '2', curKey, prevKey, String(opts.limit), String(weight), String(opts.windowMs * 2)],
  ]);
  if (!Array.isArray(out) || out.length < 3) throw new Error('upstash eval result');
  const ok = Number(out[0]) === 1;
  const state: WindowState = { window, current: Number(out[1]) || 0, previous: Number(out[2]) || 0 };
  let released = !ok; // a denied request was never counted, so there is nothing to give back
  const release = async () => {
    if (released) return;
    released = true;
    try {
      await upstash(env, [['EVAL', RELEASE_LUA, '1', curKey]]);
    } catch (e) {
      warnBackend('release', e);
    }
  };
  return result(ok, state, opts, now, 'upstash', release);
}

/* ------------------------------------------------------------------------------------------ */
/* In-memory fallback (same algorithm, per instance)                                           */
/* ------------------------------------------------------------------------------------------ */

const MAX_KEYS = 10_000;
const memory = new Map<string, WindowState>();

/** Set `key` as most recently used and keep at most MAX_KEYS entries (Map order = least recently used first). */
function touch<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_KEYS) {
    const drop = map.size - MAX_KEYS;
    let i = 0;
    for (const k of map.keys()) {
      if (i++ >= drop) break;
      map.delete(k);
    }
  }
}

/** Stored counters rolled forward to `window`. */
function memoryState(key: string, window: number): WindowState {
  const s = memory.get(key);
  if (!s || s.window < window - 1) return { window, current: 0, previous: 0 };
  if (s.window === window - 1) return { window, current: 0, previous: s.current };
  return { ...s };
}

function memoryLimit(id: string, opts: RateLimitOptions, now: number): RateLimitResult {
  const key = `${opts.prefix}:${id}`;
  const window = windowOf(now, opts);
  const state = memoryState(key, window);
  const ok = weightedCount(state, opts, now) + 1 <= opts.limit;
  touch(memory, key, ok ? { ...state, current: state.current + 1 } : state);
  let released = !ok; // a denied request was never counted, so there is nothing to give back
  const release = async () => {
    if (released) return;
    released = true;
    // Decrement the window the request was counted in, wherever that window sits now.
    const s = memory.get(key);
    if (!s) return;
    if (s.window === window && s.current > 0) s.current -= 1;
    else if (s.window === window + 1 && s.previous > 0) s.previous -= 1;
  };
  return result(ok, state, opts, now, 'memory', release);
}

/* ------------------------------------------------------------------------------------------ */
/* Public                                                                                      */
/* ------------------------------------------------------------------------------------------ */

/**
 * Check one request for `key` (a client IP, or `emailRateKey(email)`), count it only if it is allowed,
 * and say whether it is allowed. The key is HMAC-hashed before use. Never throws: Redis errors fall back
 * to the in-memory limiter.
 */
export async function rateLimit(key: string, opts: RateLimitOptions = DEMO_REQUEST_LIMITS.perIp): Promise<RateLimitResult> {
  const id = hashKey(opts.prefix, key || 'unknown');
  const now = Date.now();
  const env = upstashEnv();
  if (env) {
    try {
      return await upstashLimit(env, id, opts, now);
    } catch (e) {
      warnBackend('limit', e);
    }
  }
  return memoryLimit(id, opts, now);
}

/* ------------------------------------------------------------------------------------------ */
/* Dedupe markers (V-05)                                                                       */
/* ------------------------------------------------------------------------------------------ */

/** How long a delivered demo request is remembered: an identical repeat inside this window is not forwarded. */
export const DEMO_DEDUPE_TTL_MS = 10 * MINUTE_MS;

export interface DedupeRecord {
  lead_id: string;
  received_at: string;
}

const dedupeMemory = new Map<string, { record: DedupeRecord; expires: number }>();
const dedupeKey = (id: string) => `caspeco:dd:${id}`;

/**
 * Dedupe id of a demo request: HMAC (same key and derivation as the rate-limit keys) of the whole
 * validated request (honeypot removed, email trimmed and lower-cased). Any changed field, such as a
 * corrected phone number, makes a new id, so a correction is always forwarded. Raw values are never stored.
 */
export function demoDedupeId(request: { person: { email: string } }): string {
  const canonical = { ...request, person: { ...request.person, email: request.person.email.trim().toLowerCase() } };
  return hashKey('demo-dedupe', JSON.stringify(canonical));
}

function parseRecord(v: unknown): DedupeRecord | null {
  if (typeof v !== 'string') return null;
  try {
    const r = JSON.parse(v) as Partial<DedupeRecord>;
    return typeof r.lead_id === 'string' && typeof r.received_at === 'string'
      ? { lead_id: r.lead_id, received_at: r.received_at }
      : null;
  } catch {
    return null;
  }
}

/** The record of an identical request delivered in the last DEMO_DEDUPE_TTL_MS, or null. Never throws. */
export async function getDedupe(id: string): Promise<DedupeRecord | null> {
  const env = upstashEnv();
  if (env) {
    try {
      const [v] = await upstash(env, [['GET', dedupeKey(id)]]);
      return parseRecord(v);
    } catch (e) {
      warnBackend('dedupe_get', e);
    }
  }
  const m = dedupeMemory.get(id);
  if (!m) return null;
  if (m.expires <= Date.now()) {
    dedupeMemory.delete(id);
    return null;
  }
  return m.record;
}

/** Remember a delivered request for DEMO_DEDUPE_TTL_MS. Call only after a successful forward. Never throws. */
export async function setDedupe(id: string, record: DedupeRecord): Promise<void> {
  const env = upstashEnv();
  if (env) {
    try {
      await upstash(env, [['SET', dedupeKey(id), JSON.stringify(record), 'PX', String(DEMO_DEDUPE_TTL_MS)]]);
      return;
    } catch (e) {
      warnBackend('dedupe_set', e);
    }
  }
  touch(dedupeMemory, id, { record, expires: Date.now() + DEMO_DEDUPE_TTL_MS });
}
