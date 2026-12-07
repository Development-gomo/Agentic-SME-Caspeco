/**
 * GET /agent/v1/{resource}.json — collection endpoints.
 *
 * Routing: the folder is the dynamic segment `[resource]`, so a request for `/agent/v1/products.json`
 * arrives with params.resource === 'products.json'. The `.json` suffix is required and stripped here.
 * Static sibling folders (`index.json`, `schema.json`, `demo-request.json`) are matched first by
 * Next.js, so those three never reach this handler. Unknown names -> 404 JSON envelope.
 */

import {
  getCompany,
  getFaq,
  getSupport,
  listArticles,
  listCaseStudies,
  listIndustries,
  listIntegrations,
  listPages,
  listProducts,
  listSolutions,
  searchSite,
} from '../../../../lib/agent/data';
import { AgentError } from '../../../../lib/agent/errors';
import {
  jsonResponse,
  parseBoolParam,
  parseIntParam,
  parseLangParam,
  parseListParam,
  parseStringParam,
  readOnlyMethodHandlers,
  searchParamsOf,
  withErrors,
} from '../../../../lib/agent/http';
import type { LangOrAll } from '../../../../lib/agent/i18n';

export const runtime = 'nodejs';
// Responses depend on the query string, so they are rendered per request (dynamic segment, reads
// request.url) and cached by the CDN through `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`.
// No `revalidate` export: it has no effect on a per-request route.

type Handler = (lang: LangOrAll, sp: URLSearchParams) => unknown;

const iu = (sp: URLSearchParams) => parseBoolParam(sp, 'include_untranslated');

const ROUTES: Record<string, Handler> = {
  company: (lang) => getCompany(lang),
  products: (lang, sp) => listProducts(lang, { category: parseStringParam(sp, 'category'), include_untranslated: iu(sp) }),
  solutions: (lang, sp) => listSolutions(lang, { include_untranslated: iu(sp) }),
  industries: (lang, sp) => listIndustries(lang, { include_untranslated: iu(sp) }),
  integrations: (lang, sp) =>
    listIntegrations(lang, {
      category: parseStringParam(sp, 'category'),
      product: parseStringParam(sp, 'product'),
      include_untranslated: iu(sp),
    }),
  'case-studies': (lang, sp) =>
    listCaseStudies(lang, {
      industry: parseStringParam(sp, 'industry'),
      product: parseStringParam(sp, 'product'),
      include_untranslated: iu(sp),
    }),
  articles: (lang, sp) =>
    listArticles(lang, {
      topic: parseStringParam(sp, 'topic'),
      limit: parseIntParam(sp, 'limit'),
      offset: parseIntParam(sp, 'offset'),
      include_untranslated: iu(sp),
    }),
  faq: (lang, sp) => getFaq(lang, { topic: parseStringParam(sp, 'topic'), include_untranslated: iu(sp) }),
  support: (lang, sp) => getSupport(lang, { kind: parseStringParam(sp, 'kind'), include_untranslated: iu(sp) }),
  pages: (lang, sp) =>
    listPages(lang, {
      type: parseStringParam(sp, 'type'),
      include_excluded: parseBoolParam(sp, 'include_excluded'),
      limit: parseIntParam(sp, 'limit'),
      offset: parseIntParam(sp, 'offset'),
    }),
  search: (lang, sp) => {
    const q = sp.get('q') ?? sp.get('query') ?? '';
    return searchSite(q, lang, parseIntParam(sp, 'limit'), {
      type: parseListParam(sp, 'type'),
      offset: parseIntParam(sp, 'offset'),
      include_untranslated: iu(sp),
    });
  },
};

function resolve(param: string): Handler {
  let name = param;
  try {
    name = decodeURIComponent(param);
  } catch {
    /* keep raw */
  }
  const stem = /^([a-z-]+)\.json$/.exec(name)?.[1];
  const handler = stem && Object.prototype.hasOwnProperty.call(ROUTES, stem) ? ROUTES[stem] : undefined;
  if (!handler) {
    throw new AgentError(
      'not_found',
      `Unknown endpoint '/agent/v1/${name.slice(0, 80)}'. See https://www.caspeco.com/agent/v1/index.json for the list.`,
    );
  }
  return handler;
}

export const GET = withErrors(async (request: Request, context: { params: Promise<{ resource: string }> }) => {
  const { resource } = await context.params;
  const handler = resolve(resource);
  const sp = searchParamsOf(request);
  const lang = parseLangParam(sp);
  return jsonResponse(handler(lang, sp), { lang });
});

export const { OPTIONS, POST, PUT, PATCH, DELETE } = readOnlyMethodHandlers();
