/**
 * GET /agent/v1 -> 308 Permanent Redirect to /agent/v1/index.json (the API entry point).
 *
 * `/agent/v1/` (trailing slash) is first normalised by the site's own trailing-slash 308 to `/agent/v1`,
 * then lands here: two hops, both permanent. The Location is relative on purpose, so preview deployments
 * stay on their own host. On www.caspeco.com the main site's middleware must let exact `/agent/v1` through
 * (isAgentPath in caspeco-site/agent-proxy.mjs); otherwise it is rewritten to `/sv/agent/v1` and soft-404s.
 */

import { CACHE_CONTROL_PUBLIC, CORS_HEADERS, PATHS } from '../../../lib/agent/config';

export const dynamic = 'force-static';

export async function GET(): Promise<Response> {
  return new Response(null, {
    status: 308,
    headers: {
      Location: PATHS.apiIndex,
      'Cache-Control': CACHE_CONTROL_PUBLIC,
      ...CORS_HEADERS,
    },
  });
}

// GET only on purpose (see app/agent/v1/index.json/route.ts): Next derives HEAD from GET and answers OPTIONS itself.
