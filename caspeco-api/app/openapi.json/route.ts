import openapi from '../../agent-data/openapi.json';
import { staticResponse } from '../../lib/agent/text/shared';

export const dynamic = 'force-static';

/**
 * OpenAPI 3.1 description, always served as `application/vnd.oai.openapi+json;version=3.1`. There is no
 * `Accept` negotiation (the route is prerendered once); the body is plain JSON, so clients that expect
 * `application/json` can parse it as is.
 * Requires `resolveJsonModule: true` in tsconfig (Next.js default).
 */
export async function GET(): Promise<Response> {
  return staticResponse(JSON.stringify(openapi, null, 2), 'application/vnd.oai.openapi+json;version=3.1');
}
