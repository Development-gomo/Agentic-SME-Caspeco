/** GET /agent/v1/schema.json — JSON Schema bundle of every served shape (static folder, wins over [resource]). */

import { jsonResponse, withErrors } from '../../../../lib/agent/http';
import { buildJsonSchemaBundle } from '../../../../lib/agent/json-schema';

export const runtime = 'nodejs';
// No query parameters: rendered once at build time. (This app does not enable `cacheComponents`; if it ever
// does, remove this line, because route segment config `dynamic` is not allowed with it.)
export const dynamic = 'force-static';

export const GET = withErrors(async () =>
  jsonResponse(buildJsonSchemaBundle(), { headers: { 'Content-Type': 'application/schema+json; charset=utf-8' } }),
);

// GET only on purpose: exporting any other method (even OPTIONS) makes Next render this route per request
// instead of prerendering it. Next answers OPTIONS (Allow header) and other methods (405) itself here;
// the GET response carries Access-Control-Allow-Origin: *, which is all a simple cross-origin GET needs.
