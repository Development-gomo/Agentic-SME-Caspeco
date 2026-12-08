/**
 * GET /agent/v1/index.json — entry point of the Caspeco agent API.
 *
 * Routing note: this static folder `index.json` (and `schema.json`, `demo-request.json`) wins over
 * the sibling dynamic folder `[resource]`: Next.js always matches static segments before dynamic
 * ones, so `/agent/v1/index.json` never reaches `app/agent/v1/[resource]/route.ts`.
 */

import {
  API_VERSION,
  ENDPOINTS,
  AGENT_PAGE_URLS,
  URLS,
  endpointUrl,
  type EndpointKey,
} from '../../../../lib/agent/config';
import { buildMeta } from '../../../../lib/agent/data';
import { jsonResponse, withErrors } from '../../../../lib/agent/http';
import { BCP47, LANGS, LANG_NAMES } from '../../../../lib/agent/i18n';
import { MCP_TOOL_NAMES } from '../../../../lib/agent/mcp-catalog';
import type { EndpointInfo, IndexResponse } from '../../../../lib/agent/types';

export const runtime = 'nodejs';
// No query parameters: rendered once at build time. (This app does not enable `cacheComponents`; if it ever
// does, remove this line, because route segment config `dynamic` is not allowed with it.)
export const dynamic = 'force-static';

const L = ['lang', 'include_untranslated'];

const ENDPOINT_INFO: Array<{ key: EndpointKey; method?: 'GET' | 'POST'; description: string; params?: string[]; mcp_tool?: string }> = [
  { key: 'index', description: 'This index.' },
  { key: 'schema', description: 'JSON Schemas of every response shape.' },
  { key: 'company', description: 'Company profile, contacts, markets and facts.', params: ['lang'], mcp_tool: 'get_company' },
  { key: 'products', description: 'Products. Item endpoint: /agent/v1/products/{id}.json.', params: [...L, 'category'], mcp_tool: 'list_products' },
  { key: 'solutions', description: 'Solutions.', params: L, mcp_tool: 'list_solutions' },
  { key: 'industries', description: 'Industries served.', params: L, mcp_tool: 'list_industries' },
  {
    key: 'integrations',
    description: 'Partner integrations and categories. Item endpoint: /agent/v1/integrations/{id}.json.',
    params: [...L, 'category', 'product'],
    mcp_tool: 'list_integrations',
  },
  {
    key: 'caseStudies',
    description: 'Customer case studies. Item endpoint: /agent/v1/case-studies/{id}.json.',
    params: [...L, 'industry', 'product'],
    mcp_tool: 'list_case_studies',
  },
  { key: 'articles', description: 'Articles, newest first (paginated).', params: [...L, 'topic', 'limit', 'offset'], mcp_tool: 'list_articles' },
  { key: 'faq', description: 'Frequently asked questions.', params: [...L, 'topic'], mcp_tool: 'get_faq' },
  { key: 'support', description: 'Support, login and developer resources.', params: [...L, 'kind'], mcp_tool: 'get_support_resources' },
  { key: 'pages', description: 'Index of every public page with translations (paginated).', params: ['lang', 'type', 'include_excluded', 'limit', 'offset'] },
  { key: 'search', description: 'Full-text search (paginated).', params: ['q', ...L, 'type', 'limit', 'offset'], mcp_tool: 'search_site' },
  {
    key: 'demoRequest',
    method: 'POST',
    description: 'Request a demo on behalf of a user. Only after the user explicitly asked; agent_context.user_authorized_submission must be true.',
    mcp_tool: 'submit_demo_request',
  },
];

function build(): IndexResponse {
  const endpoints: EndpointInfo[] = ENDPOINT_INFO.map((e) => ({
    name: ENDPOINTS[e.key],
    method: e.method ?? 'GET',
    url: endpointUrl(e.key),
    description: e.description,
    ...(e.params ? { params: e.params } : {}),
    ...(e.mcp_tool ? { mcp_tool: e.mcp_tool } : {}),
  }));
  return {
    meta: buildMeta(URLS.apiIndex, 'all'),
    name: 'Caspeco agent API',
    description: `Read-only JSON API (v${API_VERSION}) with Caspeco's products, solutions, industries, integrations, case studies, articles, FAQ and support resources in six languages, plus a consent-gated demo request. The same data is available through the MCP server.`,
    languages: LANGS.map((l) => ({ code: l, bcp47: BCP47[l], name: LANG_NAMES[l], agent_page: AGENT_PAGE_URLS[l] })),
    endpoints,
    mcp: { url: URLS.mcp, transport: 'streamable-http', tools: MCP_TOOL_NAMES },
    discovery: {
      llms_txt: URLS.llmsTxt,
      llms_full_txt: URLS.llmsFullTxt,
      ai_txt: URLS.aiTxt,
      openapi: URLS.openapi,
      api_catalog: URLS.apiCatalog,
      well_known_api_catalog: URLS.wellKnownApiCatalog,
      sitemap: URLS.sitemap,
    },
  };
}

export const GET = withErrors(async () => jsonResponse(build()));

// GET only on purpose: exporting any other method (even OPTIONS) makes Next render this route per request
// instead of prerendering it. Next answers OPTIONS (Allow header) and other methods (405) itself here;
// the GET response carries Access-Control-Allow-Origin: *, which is all a simple cross-origin GET needs.
