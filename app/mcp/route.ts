/**
 * MCP server `caspeco` at exactly /mcp (this file's location — mcp-handler 2.x does not inspect the
 * path; the 1.x options basePath / disableSse / maxDuration were removed in 2.0).
 *
 * Transport: Streamable HTTP, stateless. mcp-handler 2.4 (MCP SDK v2) serves protocol 2026-07-28
 * natively and 2025-era clients (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05) through the SDK's
 * stateless legacy fallback. No SSE transport, no Redis, no sessions.
 *
 * Origin check (V-01; the Streamable HTTP spec says servers MUST validate `Origin`), on every method:
 * - no `Origin` header (server-to-server agents, curl): allowed. No CORS origin header is sent, because
 *   CORS only matters to browsers and a browser always sends `Origin` on a cross-origin request.
 * - `Origin` allowed by isMcpOriginAllowed() (lib/agent/config.ts MCP_ALLOWED_ORIGINS: the Caspeco site,
 *   http://localhost:* and http://127.0.0.1:* for MCP Inspector): allowed, and that origin is echoed in
 *   `Access-Control-Allow-Origin` with `Vary: Origin`.
 * - any other `Origin`: 403 with a JSON-RPC error body, `Cache-Control: no-store`; the handler is never
 *   called. This stops a third-party page from making its visitors' browsers call submit_demo_request,
 *   which would bypass the origin restriction on POST /agent/v1/demo-request.json (R-09).
 *
 * GET:  browsers / curl without `Accept: text/event-stream` get a small JSON description, sent with
 *       `Cache-Control: no-store` so a CDN never serves it to an MCP client's GET (fix-list 3 / R-10);
 *       MCP clients that open a GET stream are passed to the handler (which answers 405, stateless).
 *       IP diagnostics (off by default, for the go-live IP check; remove the token afterwards): when
 *       AGENT_DIAGNOSTICS_TOKEN (>= 32 chars) is set and the request's `x-agent-diagnostics-token` matches
 *       (timing-safe compare of SHA-256 digests), that JSON description also carries X-Agent-Client-IP,
 *       X-Agent-Client-IP-Source and X-Agent-Diag-Headers (lib/agent/http.ts clientIpDiagnosticHeaders).
 *       A missing or wrong token leaves the response unchanged. Token and values are never logged.
 * POST: JSON-RPC -> mcp-handler (never any diagnostics).
 * OPTIONS: CORS preflight (204 for allowed origins, 403 for others).
 * Every /mcp response is `no-store` and carries `Vary: Origin`.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { createMcpHandler } from 'mcp-handler';
import {
  API_VERSION,
  CORS_HEADERS,
  MCP_SERVER_NAME,
  isMcpOriginAllowed,
  readDiagnosticsToken,
} from '../../lib/agent/config';
import { clientIpDiagnosticHeaders, jsonResponse } from '../../lib/agent/http';
import { mcpInfoDocument, registerCaspecoTools } from '../../lib/agent/mcp-tools';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** Vercel function timeout (seconds) — replaces mcp-handler 1.x's `maxDuration` option. */
export const maxDuration = 60;
/**
 * submit_demo_request handles PII: keep it out of Vercel's default US region (iad1).
 *
 * Region: pin the project's Vercel Function Region to an EU region (arn1 Stockholm or fra1 Frankfurt) in
 * Project Settings > Functions (R-08a). The per-route `preferredRegion` export is deprecated in Next 16.
 */

const INSTRUCTIONS =
  'Caspeco (caspeco.com) makes hospitality software: POS/kassa, table booking, staff scheduling, analytics and AI assistants, ' +
  'for restaurants, cafés, bars, hotels and venues in Sweden, Norway, France, Belgium and the Netherlands. ' +
  "Every read tool takes `lang` (sv default, en, no, fr, frbg, nl, all); answer in the user's language and cite the `url` fields. " +
  'Ids are stable kebab-case (product-pos, case-…, integration-…, industry-…). Pricing is not published: refer users to Caspeco sales. ' +
  'submit_demo_request is an action: use it only after the user explicitly asks you to send a demo request, and tell them their details go to Caspeco under its privacy policy.';

const handler = createMcpHandler(registerCaspecoTools, {
  serverInfo: { name: MCP_SERVER_NAME, version: API_VERSION },
  instructions: INSTRUCTIONS,
  verboseLogs: false,
});

const ALLOW = ['GET', 'POST', 'DELETE', 'OPTIONS'];
/** Request header carrying the diagnostics token (GET /mcp only). */
const DIAGNOSTICS_TOKEN_HEADER = 'x-agent-diagnostics-token';

/** Add `value` to a comma-separated Vary header without duplicating it. */
function addVary(headers: Headers, value: string): void {
  const parts = (headers.get('Vary') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.some((p) => p.toLowerCase() === value.toLowerCase())) parts.push(value);
  headers.set('Vary', parts.join(', '));
}

/**
 * Apply the /mcp CORS policy to any response: drop whatever CORS headers it came with (jsonResponse adds
 * the read endpoints' `*`), echo the origin only when it is allowed, always `Vary: Origin` and no-store.
 */
function withCors(res: Response, origin: string | null): Response {
  const headers = new Headers(res.headers);
  for (const k of [...headers.keys()]) if (k.startsWith('access-control-')) headers.delete(k);
  if (origin) {
    for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Expose-Headers', 'Mcp-Session-Id, Mcp-Protocol-Version');
  }
  addVary(headers, 'Origin');
  headers.set('Cache-Control', 'no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/**
 * `{ ok: true, origin }` (origin null when the header is absent) or `{ ok: false, res }` with the 403.
 * Only an allowed origin is ever echoed back.
 */
function checkOrigin(request: Request): { ok: true; origin: string | null } | { ok: false; res: Response } {
  const origin = request.headers.get('origin');
  if (origin === null) return { ok: true, origin: null };
  if (isMcpOriginAllowed(origin)) return { ok: true, origin };
  console.warn(JSON.stringify({ event: 'mcp_origin_rejected', method: request.method }));
  return {
    ok: false,
    res: withCors(
      jsonResponse(
        { jsonrpc: '2.0', error: { code: -32000, message: 'Origin not allowed' }, id: null },
        { status: 403, cache: 'no-store' },
      ),
      null,
    ),
  };
}

async function handle(request: Request): Promise<Response> {
  const check = checkOrigin(request);
  if (!check.ok) return check.res;
  try {
    return withCors(await handler(request), check.origin);
  } catch (e) {
    console.error(JSON.stringify({ event: 'mcp_handler_error', error: e instanceof Error ? e.name : 'unknown' }));
    return withCors(
      jsonResponse(
        { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal error' } },
        { status: 500, cache: 'no-store' },
      ),
      check.origin,
    );
  }
}

/** SHA-256 digest, so timingSafeEqual always compares 32 bytes and the token length does not leak. */
function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * True only when AGENT_DIAGNOSTICS_TOKEN is configured (>= 32 chars) and the request's
 * `x-agent-diagnostics-token` matches it. Neither value is ever logged.
 */
function diagnosticsAllowed(request: Request): boolean {
  const expected = readDiagnosticsToken();
  if (!expected) return false;
  const given = request.headers.get(DIAGNOSTICS_TOKEN_HEADER);
  if (!given) return false;
  return timingSafeEqual(sha256(given), sha256(expected));
}

export async function GET(request: Request): Promise<Response> {
  const accept = request.headers.get('accept') ?? '';
  if (accept.includes('text/event-stream')) return handle(request);
  const check = checkOrigin(request);
  if (!check.ok) return check.res;
  const res = withCors(jsonResponse(mcpInfoDocument(), { cache: 'no-store', headers: { Vary: 'Accept' } }), check.origin);
  if (!diagnosticsAllowed(request)) return res;
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(clientIpDiagnosticHeaders(request))) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export const POST = handle;
export const DELETE = handle;

export async function OPTIONS(request: Request): Promise<Response> {
  const check = checkOrigin(request);
  if (!check.ok) return check.res;
  return withCors(new Response(null, { status: 204, headers: { Allow: ALLOW.join(', ') } }), check.origin);
}
