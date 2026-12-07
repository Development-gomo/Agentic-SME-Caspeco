/**
 * API catalogs:
 *  - `buildApiCatalog()`  -> APIs.json 0.16 (served at /api-catalog.json)
 *  - `buildLinkset()`     -> RFC 9727 / RFC 9264 linkset (served at /.well-known/api-catalog)
 * Static (no data files). All URLs come from config.ts.
 */

import {
  API_BASE,
  API_VERSION,
  AGENT_PAGE_URLS,
  CONTACT_PAGE_URLS,
  DATASET,
  DEVELOPER_PORTAL_URL,
  ENDPOINTS,
  SITE_NAME,
  URLS,
  absUrl,
} from './config';
import { LANGS, LANG_NAMES, type Lang } from './i18n';
import { MCP_TOOL_CATALOG } from './mcp-catalog';
import { ARD_URL, OPENAPI_MEDIA_TYPE, SERVER_CARD_URL } from './ard';

export const LINKSET_CONTENT_TYPE = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';

const BASE = absUrl(API_BASE);
const ep = (stem: string) => `${BASE}/${stem}.json`;

type Prop = Record<string, unknown>;

function restEndpoints(): Prop[] {
  const get = (route: string, description: string, params?: string): Prop => ({
    type: 'X-endpoint',
    route,
    method: 'GET',
    description,
    ...(params ? { 'X-parameters': params } : {}),
  });
  // Parameter lists mirror what each handler reads (app/agent/v1/**); validate-package.mjs cross-checks
  // the OpenAPI copy of these lists against the route files.
  const common = 'lang, include_untranslated';
  return [
    get(`${API_BASE}/index.json`, 'API index: languages, endpoints, MCP tools and discovery URLs (no parameters)'),
    get(`${API_BASE}/schema.json`, 'JSON Schemas of the served types (no parameters)'),
    get(`${API_BASE}/company.json`, 'Company profile, facts, offices and contact channels', 'lang'),
    get(`${API_BASE}/products.json`, 'Products (POS, booking, staff, analytics, AI assistants, hardware)', `${common}, category`),
    get(`${API_BASE}/products/{id}.json`, 'One product by stable id, e.g. product-pos', common),
    get(`${API_BASE}/solutions.json`, 'Solutions by business stage', common),
    get(`${API_BASE}/industries.json`, 'Industries Caspeco serves', common),
    get(`${API_BASE}/integrations.json`, 'Integration partners with categories', `${common}, category, product`),
    get(`${API_BASE}/integrations/{id}.json`, 'One integration by stable id', common),
    get(`${API_BASE}/case-studies.json`, 'Customer case studies with published results', `${common}, industry, product`),
    get(`${API_BASE}/case-studies/{id}.json`, 'One case study by stable id', common),
    get(`${API_BASE}/articles.json`, 'News and articles (paginated)', `${common}, topic, limit, offset`),
    get(`${API_BASE}/faq.json`, 'Frequently asked questions', `${common}, topic`),
    get(`${API_BASE}/support.json`, 'Support, help centre, login, documents and developer portal links', `${common}, kind`),
    get(`${API_BASE}/pages.json`, 'Index of site pages in all languages (paginated)', 'lang, type, include_excluded, limit, offset'),
    get(`${API_BASE}/search.json`, 'Full-text search across entities except pages (paginated)', `${common}, q, type, limit, offset`),
    {
      type: 'X-endpoint',
      route: `${API_BASE}/demo-request.json`,
      method: 'POST',
      description:
        'Submit a demo request on behalf of a human user. Requires agent_context.user_authorized_submission: true, which may only be set after the user explicitly asked for the submission.',
      'X-agent-actionable': true,
      'X-requires-consent': true,
    },
  ];
}


/**
 * APIs.json 0.16. `apis` lists only real APIs (the agent REST API, the MCP server and the external product
 * APIs on the developer portal). Non-API resources (agent pages, llms.txt, ai.txt, ARD, sitemap, robots.txt,
 * contact pages) are listed once under the top-level `X-discovery` extension.
 */
export function buildApiCatalog() {
  const modified = DATASET.dateModified;
  const perLangUrls = (urls: Record<Lang, string>) =>
    Object.fromEntries((LANGS as readonly Lang[]).map((l) => [l, urls[l]])) as Record<Lang, string>;

  const apis: Array<Record<string, unknown>> = [
    {
      name: `${SITE_NAME} public REST API (agent layer)`,
      description:
        'Read-only JSON API with curated, sourced Caspeco content in six languages (company, products, solutions, industries, integrations, case studies, articles, FAQ, support, pages, search) and one consent-gated POST (demo request). No authentication. This is separate from the authenticated product APIs on the developer portal.',
      baseURL: BASE,
      humanURL: AGENT_PAGE_URLS.en,
      'X-format': 'JSON (OpenAPI 3.1)',
      'X-purpose': 'Structured access to Caspeco content and demo requests for AI agents',
      properties: [
        { type: 'OpenAPI', url: URLS.openapi },
        { type: 'X-openapi-media-type', value: OPENAPI_MEDIA_TYPE },
        { type: 'X-index', url: URLS.apiIndex },
        { type: 'X-authentication', value: 'none' },
        ...restEndpoints(),
      ],
      tags: ['rest-api', 'openapi', 'json', 'agent-actionable', 'multilingual'],
    },
    {
      name: `${SITE_NAME} MCP server`,
      description:
        'Model Context Protocol server (stateless Streamable HTTP, no authentication). Read tools return the same data as the REST API; submit_demo_request sends a demo request and may only be called after the user explicitly asked.',
      baseURL: URLS.mcp,
      humanURL: AGENT_PAGE_URLS.en,
      'X-format': 'MCP (JSON-RPC over Streamable HTTP)',
      'X-transport': 'Streamable HTTP (MCP spec)',
      'X-purpose': 'Tool access to Caspeco content for MCP-capable agents',
      properties: [
        { type: 'X-mcp-server-card', url: SERVER_CARD_URL },
        { type: 'X-authentication', value: 'none' },
        ...MCP_TOOL_CATALOG.map((t) => ({
          type: 'X-mcp-tool',
          name: t.name,
          description: t.description,
          'X-kind': t.kind,
        })),
      ],
      tags: ['mcp', 'agent-actionable', 'multilingual'],
    },
    {
      name: `${SITE_NAME} developer portal (external product APIs)`,
      description:
        'Documentation for Caspeco product APIs (booking, analytics, payments). Hosted at developers.caspeco.se; the APIs require authentication and are intended for customers and integration partners.',
      baseURL: DEVELOPER_PORTAL_URL,
      humanURL: DEVELOPER_PORTAL_URL,
      'X-format': 'HTML documentation',
      'X-purpose': 'Authenticated product API documentation',
      properties: [
        { type: 'X-authentication', value: 'required' },
        { type: 'X-documentation', url: DEVELOPER_PORTAL_URL },
      ],
      tags: ['developer-portal', 'authentication-required', 'external'],
    },
  ];

  return {
    name: `${SITE_NAME} machine-readable resources`,
    description:
      'Catalog of the APIs published by Caspeco (hospitality software: POS, booking, staff management, analytics and AI assistants). Other machine-readable resources are listed under X-discovery.',
    url: URLS.apiCatalog,
    created: '2026-12-02',
    modified,
    specificationVersion: '0.16',
    tags: ['hospitality', 'restaurant', 'pos', 'booking', 'agentic-web'],
    apis,
    maintainers: [
      {
        FN: `${SITE_NAME} website team`,
        email: 'info@caspeco.se',
        url: CONTACT_PAGE_URLS.en,
      },
    ],
    'X-organization': {
      name: SITE_NAME,
      legalName: 'Caspeco AB',
      url: absUrl('/'),
      description: 'Swedish software company building connected business software for the hospitality industry.',
      languages: (LANGS as readonly Lang[]).map((l) => ({ code: l, name: LANG_NAMES[l], agent_page: AGENT_PAGE_URLS[l] })),
      contact: { email: 'info@caspeco.se', url: CONTACT_PAGE_URLS.en },
    },
    /** Non-API machine-readable resources (one place; not repeated in `apis`). */
    'X-discovery': {
      agent_page: AGENT_PAGE_URLS.sv,
      agent_pages: perLangUrls(AGENT_PAGE_URLS),
      llms_txt: URLS.llmsTxt,
      llms_full_txt: URLS.llmsFullTxt,
      ai_txt: URLS.aiTxt,
      openapi: URLS.openapi,
      rest_api_index: URLS.apiIndex,
      mcp: URLS.mcp,
      mcp_server_card: SERVER_CARD_URL,
      api_catalog_linkset: URLS.wellKnownApiCatalog,
      ard: ARD_URL,
      sitemap: URLS.sitemap,
      robots: URLS.robots,
      contact_pages: perLangUrls(CONTACT_PAGE_URLS),
      api_version: API_VERSION,
      endpoints: Object.values(ENDPOINTS).map(ep),
    },
  };
}

/**
 * RFC 9727 API catalog document (RFC 9264 linkset). Anchors are the documents agents can actually fetch:
 * the REST API's entry point is `/agent/v1/index.json` (`/agent/v1` itself only 308-redirects there).
 * `service-meta` (RFC 9727 section 3) points at the index, which describes the API (endpoints, languages, tools).
 */
export function buildLinkset() {
  return {
    linkset: [
      {
        anchor: URLS.apiIndex,
        'service-desc': [{ href: URLS.openapi, type: OPENAPI_MEDIA_TYPE, title: 'OpenAPI 3.1 description' }],
        'service-doc': [{ href: AGENT_PAGE_URLS.en, type: 'text/html', title: 'Caspeco agent page' }],
        'service-meta': [{ href: URLS.apiIndex, type: 'application/json', title: 'API index' }],
      },
      {
        anchor: URLS.mcp,
        'service-desc': [{ href: SERVER_CARD_URL, type: 'application/mcp-server-card+json', title: 'MCP server card' }],
        'service-doc': [{ href: AGENT_PAGE_URLS.en, type: 'text/html', title: 'Caspeco agent page' }],
      },
      {
        anchor: DEVELOPER_PORTAL_URL,
        'service-doc': [{ href: DEVELOPER_PORTAL_URL, type: 'text/html', title: 'Caspeco developer portal (authentication required)' }],
      },
    ],
  };
}
