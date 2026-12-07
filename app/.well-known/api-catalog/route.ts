import { CACHE_CONTROL_PUBLIC, CORS_HEADERS } from '../../../lib/agent/config';
import { LINKSET_CONTENT_TYPE, buildLinkset } from '../../../lib/agent/catalog';

export const dynamic = 'force-static';

/** RFC 9727: the API catalog is a linkset; its own location is advertised with rel="api-catalog". */
const CATALOG_LINK = '</.well-known/api-catalog>; rel="api-catalog"';

export async function GET(): Promise<Response> {
  return new Response(JSON.stringify(buildLinkset(), null, 2), {
    status: 200,
    headers: {
      'Content-Type': LINKSET_CONTENT_TYPE,
      'Cache-Control': CACHE_CONTROL_PUBLIC,
      'X-Content-Type-Options': 'nosniff',
      Link: CATALOG_LINK,
      ...CORS_HEADERS,
    },
  });
}

// GET only on purpose: Next derives HEAD from GET, and any extra method export would make this route dynamic.
