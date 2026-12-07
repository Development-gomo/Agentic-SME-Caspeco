/**
 * GET /agent/v1/{products|integrations|case-studies}/{id}.json — item endpoints.
 *
 * Routing: `/agent/v1/products/product-pos.json` -> params { resource: 'products', id: 'product-pos.json' }.
 * The `.json` suffix is required and stripped; the id must match ID_PATTERN. Other collections or
 * unknown ids -> 404 JSON envelope (data-model §4.A.5 for "exists, but not in this language").
 */

import { ID_MAX_LENGTH, ID_PATTERN } from '../../../../../lib/agent/config';
import { getCaseStudy, getIntegration, getProduct } from '../../../../../lib/agent/data';
import { AgentError } from '../../../../../lib/agent/errors';
import {
  jsonResponse,
  parseBoolParam,
  parseLangParam,
  readOnlyMethodHandlers,
  searchParamsOf,
  withErrors,
} from '../../../../../lib/agent/http';
import type { LangOrAll } from '../../../../../lib/agent/i18n';

export const runtime = 'nodejs';
// Query-dependent (lang, include_untranslated): per-request render, CDN-cached via Cache-Control.
// No `revalidate` export: it has no effect on a per-request route.

type ItemHandler = (id: string, lang: LangOrAll, includeUntranslated: boolean) => unknown;

const ITEM_ROUTES: Record<string, ItemHandler> = {
  products: (id, lang, iu) => getProduct(id, lang, { include_untranslated: iu }),
  integrations: (id, lang, iu) => getIntegration(id, lang, { include_untranslated: iu }),
  'case-studies': (id, lang, iu) => getCaseStudy(id, lang, { include_untranslated: iu }),
};

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export const GET = withErrors(
  async (request: Request, context: { params: Promise<{ resource: string; id: string }> }) => {
    const { resource, id: rawId } = await context.params;
    const collection = safeDecode(resource);
    const handler = Object.prototype.hasOwnProperty.call(ITEM_ROUTES, collection) ? ITEM_ROUTES[collection] : undefined;
    const file = safeDecode(rawId);
    const id = /^(.+)\.json$/.exec(file)?.[1];
    if (!handler || !id || id.length > ID_MAX_LENGTH || !ID_PATTERN.test(id)) {
      throw new AgentError(
        'not_found',
        `Unknown endpoint '/agent/v1/${collection.slice(0, 40)}/${file.slice(0, 130)}'. Item endpoints: /agent/v1/{products|integrations|case-studies}/{id}.json.`,
      );
    }
    const sp = searchParamsOf(request);
    const lang = parseLangParam(sp);
    return jsonResponse(handler(id, lang, parseBoolParam(sp, 'include_untranslated')), { lang });
  },
);

export const { OPTIONS, POST, PUT, PATCH, DELETE } = readOnlyMethodHandlers();
