/**
 * Single source of truth for every URL, path and constant used by the Caspeco agent layer
 * (agent pages, /agent/v1 JSON API, MCP server, llms.txt, ai.txt, OpenAPI, API catalog).
 *
 * Rules (see research/data-model.md):
 * - Canonical public URLs: https://www.caspeco.com + path, no trailing slash, no `/sv/` prefix.
 * - Never hardcode these URLs elsewhere — import from here.
 * - Agent endpoints must NOT live under `/api/` (robots.txt disallows `/api/` for `User-agent: *`).
 * - No runtime dependencies.
 */

import { LANGS, localizePath, type Lang } from './i18n';

/* ------------------------------------------------------------------------------------------ */
/* Site, versions, dataset                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** Production origin. Kept constant on previews too: canonical URLs always point at production. */
export const SITE_URL = 'https://www.caspeco.com';
export const SITE_NAME = 'Caspeco';

/** Base path of the JSON API. */
export const API_BASE = '/agent/v1';
/** Semantic version of the API contract (OpenAPI `info.version`, MCP server version). */
export const API_VERSION = '1.0.0';

/** Curated dataset release. Bump `dateModified` (and `version` on shape changes) on every data refresh. */
export const DATASET = {
  version: '1.0.0',
  dateModified: '2026-12-07',
} as const;

/* ------------------------------------------------------------------------------------------ */
/* URL helpers                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/**
 * Absolute canonical URL for a site path.
 * - Absolute http(s) URLs are returned unchanged.
 * - Adds a leading slash, strips trailing slashes (except the root, which is `https://www.caspeco.com/`).
 * - Query string and hash are preserved.
 */
export function absUrl(path = '/'): string {
  if (/^https?:\/\//i.test(path)) return path;
  const m = /^([^?#]*)(.*)$/.exec(path.startsWith('/') ? path : `/${path}`);
  let pathname = m?.[1] ?? '/';
  const rest = m?.[2] ?? '';
  pathname = pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
  return `${SITE_URL}${pathname || '/'}${rest}`;
}

/** Build a Record<Lang, T> from a per-language function. */
export function perLang<T>(fn: (lang: Lang) => T): Record<Lang, T> {
  return Object.fromEntries(LANGS.map((l) => [l, fn(l)])) as Record<Lang, T>;
}

/* ------------------------------------------------------------------------------------------ */
/* Discovery files and protocol endpoints (paths)                                              */
/* ------------------------------------------------------------------------------------------ */

export const PATHS = {
  home: '/',
  llmsTxt: '/llms.txt',
  llmsFullTxt: '/llms-full.txt',
  aiTxt: '/ai.txt',
  openapi: '/openapi.json',
  apiCatalog: '/api-catalog.json',
  wellKnownApiCatalog: '/.well-known/api-catalog',
  mcp: '/mcp',
  sitemap: '/sitemap.xml',
  robots: '/robots.txt',
  apiIndex: `${API_BASE}/index.json`,
} as const;

export type PathKey = keyof typeof PATHS;

/** Absolute versions of PATHS. */
export const URLS = Object.fromEntries(
  Object.entries(PATHS).map(([k, p]) => [k, absUrl(p)]),
) as { readonly [K in PathKey]: string };

/** Agent page per language: '/agent', '/en/agent', '/no/agent', '/fr/agent', '/frbg/agent', '/nl/agent'. */
export const AGENT_PAGE_PATHS: Record<Lang, string> = perLang((l) => localizePath(l, '/agent'));
export const AGENT_PAGE_URLS: Record<Lang, string> = perLang((l) => absUrl(AGENT_PAGE_PATHS[l]));

/** Human contact pages (verified in sitemap.xml 2026-12-02). */
export const CONTACT_PAGE_PATHS: Record<Lang, string> = {
  sv: '/kontakt',
  en: '/en/contact-us',
  no: '/no/kontakt',
  fr: '/fr/contactez-nous',
  frbg: '/frbg/contact',
  nl: '/nl/contact',
};
export const CONTACT_PAGE_URLS: Record<Lang, string> = perLang((l) => absUrl(CONTACT_PAGE_PATHS[l]));

/** Home page per language: 'https://www.caspeco.com/', 'https://www.caspeco.com/en', ... */
export const HOME_URLS: Record<Lang, string> = perLang((l) => absUrl(localizePath(l, '/')));

/** External developer portal (docs.caspeco.com 308-redirects here). */
export const DEVELOPER_PORTAL_URL = 'https://developers.caspeco.se';

/* ------------------------------------------------------------------------------------------ */
/* JSON API endpoints                                                                          */
/* ------------------------------------------------------------------------------------------ */

/** Collection endpoints: name -> file stem under /agent/v1/. */
export const ENDPOINTS = {
  index: 'index',
  schema: 'schema',
  company: 'company',
  products: 'products',
  solutions: 'solutions',
  industries: 'industries',
  integrations: 'integrations',
  caseStudies: 'case-studies',
  articles: 'articles',
  faq: 'faq',
  support: 'support',
  pages: 'pages',
  search: 'search',
  demoRequest: 'demo-request',
} as const;

export type EndpointKey = keyof typeof ENDPOINTS;
export type EndpointStem = (typeof ENDPOINTS)[EndpointKey];

/** Collections that also expose `/agent/v1/{stem}/{id}.json`. */
export const ITEM_ENDPOINTS = ['products', 'integrations', 'case-studies'] as const;
export type ItemEndpointStem = (typeof ITEM_ENDPOINTS)[number];

/** '/agent/v1/products.json' */
export function endpointPath(key: EndpointKey): string {
  return `${API_BASE}/${ENDPOINTS[key]}.json`;
}
/** 'https://www.caspeco.com/agent/v1/products.json' */
export function endpointUrl(key: EndpointKey): string {
  return absUrl(endpointPath(key));
}
/** '/agent/v1/products/product-pos.json' */
export function itemPath(stem: ItemEndpointStem, id: string): string {
  return `${API_BASE}/${stem}/${encodeURIComponent(id)}.json`;
}
export function itemUrl(stem: ItemEndpointStem, id: string): string {
  return absUrl(itemPath(stem, id));
}

/* ------------------------------------------------------------------------------------------ */
/* Middleware passthrough                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** ARD manifest path (lib/agent/ard.ts has the same value as ARD_PATH; kept here so config stays dependency-free). */
export const WELL_KNOWN_ARD_PATH = '/.well-known/ard.json';
/** Prefix of the MCP well-known files (`/.well-known/mcp/server-card.json`). */
export const WELL_KNOWN_MCP_PREFIX = '/.well-known/mcp/';

/**
 * The agent layer's own non-page paths: discovery files, the agent `/.well-known/` files, `/mcp` and the
 * JSON API. This app is its own Vercel project; www.caspeco.com proxies these paths to it with
 * `beforeFiles` rewrites, and its locale middleware must NOT rewrite them to `/sv/...` first (every
 * unknown path there becomes a soft-404). Nothing in this app imports these lists at runtime: they are
 * the reference for the main-site kit `caspeco-site/agent-proxy.mjs`, which mirrors them (zero imports)
 * and adds the six agent page paths (`/agent`, `/en/agent`, ...) and the `/agent-static/` asset prefix.
 * Keep the two in sync (tools/validate-package.mjs checks the kit).
 *
 * Only the agent's own `/.well-known/` files pass through (R-24): `/.well-known/ard.json`,
 * `/.well-known/api-catalog` and everything under `/.well-known/mcp/`. Other `.well-known` files
 * (security.txt, apple-app-site-association, assetlinks.json, ...) keep their current handling.
 * `/agent/v1` and `/agent/v1/` themselves are listed so the API base never becomes a soft-404 (fix-list 4).
 */
export const AGENT_PASSTHROUGH_EXACT: readonly string[] = [
  PATHS.llmsTxt,
  PATHS.llmsFullTxt,
  PATHS.aiTxt,
  PATHS.openapi,
  PATHS.apiCatalog,
  PATHS.wellKnownApiCatalog,
  WELL_KNOWN_ARD_PATH,
  PATHS.mcp,
  API_BASE,
  `${API_BASE}/`,
];
export const AGENT_PASSTHROUGH_PREFIXES: readonly string[] = [`${API_BASE}/`, `${PATHS.mcp}/`, WELL_KNOWN_MCP_PREFIX];

/** Reference check for the lists above (the kit's isAgentPath() also matches agent pages and /agent-static/). */
export function isAgentPath(pathname: string): boolean {
  return (
    AGENT_PASSTHROUGH_EXACT.includes(pathname) ||
    AGENT_PASSTHROUGH_PREFIXES.some((p) => pathname.startsWith(p))
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Identifiers                                                                                 */
/* ------------------------------------------------------------------------------------------ */

/**
 * Entity id prefixes. Ids are globally unique, kebab-case, language-neutral and stable;
 * the same id is used as API id, MCP id and agent-page anchor (`id="product-pos"`).
 */
export const ID_PREFIX = {
  company: '', // the single company record has id 'caspeco'
  product: 'product-',
  solution: 'solution-',
  industry: 'industry-',
  integrationCategory: 'integration-category-',
  integration: 'integration-',
  caseStudy: 'case-',
  article: 'article-',
  faq: 'faq-',
  support: 'support-',
  page: 'page-', // group_id of pages that are not an entity's canonical page
  office: 'office-',
  person: 'person-',
  fact: 'fact-',
  contact: 'contact-',
} as const;

/** Valid id: lower-case ASCII kebab-case, at most ID_MAX_LENGTH chars. */
export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ID_MAX_LENGTH = 120;

export const COMPANY_ID = 'caspeco';
export const MCP_SERVER_NAME = 'caspeco';
export const WP_PLUGIN_SLUG = 'caspeco-agent-leads';
/** Lead ids: `caspeco-lead-YYYY-XXXXXXXX` (8 upper-case hex chars). */
export const LEAD_ID_PREFIX = 'caspeco-lead';
export const LEAD_ID_PATTERN = /^caspeco-lead-\d{4}-[0-9A-F]{8}$/;

/* ------------------------------------------------------------------------------------------ */
/* Data files (agent-data/)                                                                   */
/* ------------------------------------------------------------------------------------------ */

/** Every file has the shape `{ meta: { version, generated_at, sources }, items: [...] }`. */
export const DATA_FILES = {
  company: 'company.json',
  products: 'products.json',
  solutions: 'solutions.json',
  industries: 'industries.json',
  integrationCategories: 'integration-categories.json',
  integrations: 'integrations.json',
  caseStudies: 'case-studies.json',
  articles: 'articles.json',
  faq: 'faq.json',
  support: 'support.json',
  pages: 'pages.json',
} as const;

/* ------------------------------------------------------------------------------------------ */
/* HTTP contract                                                                               */
/* ------------------------------------------------------------------------------------------ */

export const CACHE_CONTROL_PUBLIC = 'public, s-maxage=3600, stale-while-revalidate=86400';
/** 4xx answers to GET (400, 404, ...): short CDN cache so a fix or new item shows up within a minute (R-19). */
export const CACHE_CONTROL_ERROR = 'public, s-maxage=60';
export const CACHE_CONTROL_NO_STORE = 'no-store';

/**
 * CORS for the read endpoints: any origin (public data, no credentials). /mcp reuses the methods,
 * headers and max-age, but replaces the `*` origin with an echo of an allowed origin (MCP_ALLOWED_ORIGINS).
 */
export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
} as const;

/**
 * CORS for the demo-request action (R-09): only the Caspeco site itself may POST from a browser.
 * Agents call server to server (CORS does not apply), so this only stops third-party pages from making
 * their visitors' browsers submit leads. Read endpoints keep CORS_HEADERS (`*`).
 */
export const ACTION_CORS_ORIGIN = SITE_URL;
export const ACTION_CORS_HEADERS = {
  'Access-Control-Allow-Origin': ACTION_CORS_ORIGIN,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
} as const;

/**
 * Browser origins allowed to call /mcp (V-01). The MCP Streamable HTTP spec says servers MUST validate
 * `Origin`. Requests without an `Origin` header (server-to-server agents, curl) are always allowed; a
 * request whose `Origin` is not listed here gets 403 and never reaches the MCP handler, so a third-party
 * page cannot make its visitors' browsers call `submit_demo_request`.
 * - exact origins: the Caspeco site itself
 * - patterns: http://localhost and http://127.0.0.1 on any port (MCP Inspector, local development)
 */
export const MCP_ALLOWED_ORIGINS = {
  exact: [SITE_URL] as readonly string[],
  patterns: [/^http:\/\/localhost(?::\d{1,5})?$/, /^http:\/\/127\.0\.0\.1(?::\d{1,5})?$/] as readonly RegExp[],
} as const;

/** True when a browser `Origin` header value may call /mcp. */
export function isMcpOriginAllowed(origin: string): boolean {
  return MCP_ALLOWED_ORIGINS.exact.includes(origin) || MCP_ALLOWED_ORIGINS.patterns.some((re) => re.test(origin));
}

/** `Link` header value added to every JSON API response. */
export const LINK_HEADER = `<${absUrl(PATHS.openapi)}>; rel="service-desc", <${absUrl(PATHS.wellKnownApiCatalog)}>; rel="api-catalog"`;

/** Error code -> HTTP status. The `ErrorCode` type in types.ts is derived from this map. */
export const ERROR_STATUS = {
  invalid_lang: 400,
  invalid_parameter: 400,
  invalid_json: 400,
  validation_failed: 400,
  invalid_signature: 401, // WP plugin only (HMAC check of the Next.js -> WP forward)
  consent_required: 403,
  not_found: 404,
  method_not_allowed: 405,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  internal_error: 500,
  upstream_error: 502,
  not_configured: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Pagination / size limits. Lists not named here are returned unpaginated. */
export const LIMITS = {
  articles: { default: 50, max: 200 },
  pages: { default: 100, max: 1000 },
  search: { default: 10, max: 50, minQueryLength: 2, maxQueryLength: 200 },
  demoRequestMaxBytes: 16 * 1024,
  /** Allowed clock skew for the HMAC-signed Next.js -> WordPress lead forward. */
  hmacMaxSkewSeconds: 300,
} as const;

/* ------------------------------------------------------------------------------------------ */
/* Lead delivery                                                                               */
/* ------------------------------------------------------------------------------------------ */

/** HubSpot account behind the site's demo form (optional Forms API adapter, behind a flag). */
export const HUBSPOT = {
  portalId: '144556501',
  region: 'eu1',
} as const;

/**
 * Environment variable NAMES (values live in Vercel / .env, never in code). This is the complete list
 * of variables lib/agent/* reads (besides Vercel's own system variable VERCEL, see isVercel()); code reads
 * them only through these names. Keep `.env.example` in sync.
 * There is deliberately no default lead recipient: without WP config the endpoint answers 503 `not_configured`.
 */
export const ENV = {
  /** 'false' switches the lead action off (REST + MCP answer 503); anything else / unset = on. */
  leadsEnabled: 'AGENT_LEADS_ENABLED',
  /** https:// URL of the WP plugin endpoint, e.g. https://<wp-backend-host>/wp-json/caspeco-agent/v1/demo-request */
  wpLeadEndpoint: 'AGENT_LEADS_WP_ENDPOINT',
  /** HMAC secret shared with the WP plugin (signs the forward). */
  hmacSecret: 'AGENT_LEADS_HMAC_SECRET',
  /** Optional key for hashing rate-limit keys (HMAC-SHA256). Falls back to AGENT_LEADS_HMAC_SECRET. */
  rateLimitSalt: 'AGENT_RATE_LIMIT_SALT',
  /** 'true' to also submit to HubSpot. */
  hubspotEnabled: 'AGENT_HUBSPOT_ENABLED',
  hubspotFormGuid: 'AGENT_HUBSPOT_FORM_GUID',
  /** Upstash Redis REST (shared rate-limit counters). Takes precedence over the KV_* pair. */
  upstashUrl: 'UPSTASH_REDIS_REST_URL',
  upstashToken: 'UPSTASH_REDIS_REST_TOKEN',
  /** Vercel KV (same REST API as Upstash). */
  kvUrl: 'KV_REST_API_URL',
  kvToken: 'KV_REST_API_TOKEN',
  /**
   * Optional. Name of the ONE request header that carries the real client IP (case-insensitive, e.g.
   * `x-real-ip`). When set, lib/agent/http.ts clientIp() trusts only that header; when unset it uses the
   * Vercel defaults. Set it only if the go-live IP check (AGENT_DIAGNOSTICS_TOKEN) shows the defaults are wrong.
   */
  clientIpHeader: 'AGENT_CLIENT_IP_HEADER',
  /**
   * Optional, off by default. Shared token (>= 32 chars; shorter values are ignored) that makes GET /mcp
   * answer the client-IP diagnostic headers. For the go-live IP check only: remove it afterwards.
   */
  diagnosticsToken: 'AGENT_DIAGNOSTICS_TOKEN',
} as const;

export type EnvKey = keyof typeof ENV;

/** Trimmed value of an agent-layer environment variable, or undefined when unset/empty. */
export function readEnv(key: EnvKey): string | undefined {
  const v = process.env[ENV[key]]?.trim();
  return v ? v : undefined;
}

/**
 * True when running on Vercel. `VERCEL` is a system variable that Vercel sets itself (not configuration,
 * so it is not in ENV / .env.example).
 */
export function isVercel(): boolean {
  return Boolean(process.env.VERCEL);
}

/** RFC 9110 field-name (token) characters, lower-case. */
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9a-z-]+$/;

export type ClientIpHeaderSetting = { mode: 'default' } | { mode: 'header'; name: string } | { mode: 'invalid' };

/**
 * AGENT_CLIENT_IP_HEADER, lower-cased: `{ mode: 'default' }` when unset, `{ mode: 'header', name }` when it
 * is a valid header name, `{ mode: 'invalid' }` otherwise (then no header is trusted and the IP is unknown:
 * fail closed rather than fall back to headers the operator chose not to trust).
 */
export function readClientIpHeader(): ClientIpHeaderSetting {
  const v = readEnv('clientIpHeader')?.toLowerCase();
  if (!v) return { mode: 'default' };
  return HEADER_NAME_PATTERN.test(v) && v.length <= 100 ? { mode: 'header', name: v } : { mode: 'invalid' };
}

/** Minimum length of AGENT_DIAGNOSTICS_TOKEN; a shorter value is ignored (diagnostics stay off). */
export const DIAGNOSTICS_TOKEN_MIN_LENGTH = 32;

/** AGENT_DIAGNOSTICS_TOKEN when set and at least DIAGNOSTICS_TOKEN_MIN_LENGTH chars, else undefined. Never log it. */
export function readDiagnosticsToken(): string | undefined {
  const t = readEnv('diagnosticsToken');
  return t && t.length >= DIAGNOSTICS_TOKEN_MIN_LENGTH ? t : undefined;
}
