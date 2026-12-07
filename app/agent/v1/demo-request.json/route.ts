/**
 * POST /agent/v1/demo-request.json — consent-gated demo request (same logic as MCP submit_demo_request).
 * Static folder: wins over the sibling dynamic `[resource]` folder.
 *
 * HTTP checks here: 415 (Content-Type), 413 (> LIMITS.demoRequestMaxBytes), 400 invalid_json.
 * Everything else (403 consent, honeypot, 400 validation, 503, 429, 502, 202) lives in lib/agent/demo-request.ts.
 *
 * CORS (R-09): every response of this route answers `Access-Control-Allow-Origin: https://www.caspeco.com`
 * with `Vary: Origin` (ACTION_CORS_HEADERS), not `*`. Agents call server to server, where CORS does not
 * apply; this only stops third-party pages from making their visitors' browsers submit leads.
 * The read endpoints and /mcp keep `*`.
 */

import { ACTION_CORS_HEADERS, endpointUrl } from '../../../../lib/agent/config';
import { submitDemoRequest } from '../../../../lib/agent/demo-request';
import {
  clientIp,
  jsonResponse,
  methodNotAllowed,
  optionsResponse,
  readJsonBody,
  toErrorResponse,
  userAgent,
} from '../../../../lib/agent/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
/**
 * Lead PII: keep it out of Vercel's default US region (iad1), close to the EU WordPress host.
 *
 * Region: pin the project's Vercel Function Region to an EU region (arn1 Stockholm or fra1 Frankfurt) in
 * Project Settings > Functions (R-08a). The per-route `preferredRegion` export is deprecated in Next 16.
 */

const ALLOW = ['POST', 'OPTIONS'] as const;

/** Replace the default `*` CORS headers with the action's origin-restricted set. */
function withActionCors(res: Response): Response {
  for (const [k, v] of Object.entries(ACTION_CORS_HEADERS)) res.headers.set(k, v);
  return res;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { data } = await readJsonBody(request);
    const outcome = await submitDemoRequest(data, {
      channel: 'rest',
      ip: clientIp(request),
      userAgent: userAgent(request),
    });
    return withActionCors(
      jsonResponse(outcome.body, { status: outcome.status, cache: 'no-store', headers: outcome.headers }),
    );
  } catch (e) {
    return withActionCors(toErrorResponse(e, 'no-store'));
  }
}

export async function OPTIONS(): Promise<Response> {
  return withActionCors(optionsResponse(ALLOW));
}

const USAGE =
  `Use POST with Content-Type: application/json to ${endpointUrl('demoRequest')}. ` +
  'Send only after the user explicitly asked you to request a Caspeco demo; set agent_context.user_authorized_submission to true. ' +
  `Body schema: ${endpointUrl('schema')} ($defs.DemoRequest) or ${endpointUrl('index')}.`;

const notAllowed = async () => withActionCors(methodNotAllowed(ALLOW, USAGE));

export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
