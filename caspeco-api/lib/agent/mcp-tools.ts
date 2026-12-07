/**
 * MCP tools of the `caspeco` server (/mcp). 14 tools: 13 read tools + submit_demo_request.
 *
 * - `MCP_TOOL_CATALOG`, `MCP_TOOL_NAMES` and `McpToolInfo` live in ./mcp-catalog.ts (no zod, no SDK) and
 *   are re-exported here. Discovery code should import them from ./mcp-catalog directly.
 * - `registerCaspecoTools(server)` registers the tools on an `McpServer` from
 *   `@modelcontextprotocol/server` v2 (used by app/mcp/route.ts through mcp-handler 2.x).
 * - Tools call lib/agent/data.ts directly (no HTTP self-calls) and return the same JSON envelope
 *   as REST as text content. Failures return `isError: true` with an ErrorResponse JSON.
 */

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { API_VERSION, LIMITS, MCP_SERVER_NAME, URLS } from './config';
import {
  ENTITY_TYPES,
  PRODUCT_CATEGORIES,
  SUPPORT_KINDS,
  getCaseStudy,
  getCompany,
  getFaq,
  getIntegration,
  getProduct,
  getSupport,
  listArticles,
  listCaseStudies,
  listIndustries,
  listIntegrations,
  listProducts,
  listSolutions,
  searchSite,
} from './data';
import { submitDemoRequest } from './demo-request';
import { errorBody, isAgentError } from './errors';
import { parseLang, type LangOrAll } from './i18n';
import { DemoRequestToolSchema, IdParam, IncludeUntranslatedParam, LangParam, SearchQueryParam } from './schemas';
import { MCP_TOOL_CATALOG, MCP_TOOL_NAMES, SUBMIT_DEMO_REQUEST_DESCRIPTION, type McpToolInfo } from './mcp-catalog';

/* ------------------------------------------------------------------------------------------ */
/* Catalog (metadata) — lives in ./mcp-catalog (dependency-free); re-exported for old imports  */
/* ------------------------------------------------------------------------------------------ */

export { MCP_TOOL_CATALOG, MCP_TOOL_NAMES, SUBMIT_DEMO_REQUEST_DESCRIPTION };
export type { McpToolInfo };

/* ------------------------------------------------------------------------------------------ */
/* Input schemas                                                                               */
/* ------------------------------------------------------------------------------------------ */

const langShape = {
  lang: LangParam.optional(),
  include_untranslated: IncludeUntranslatedParam.optional(),
};

const optId = (desc: string) => IdParam.optional().describe(desc);
const limitParam = (spec: { default: number; max: number }) =>
  z.number().int().min(1).max(spec.max).optional().describe(`Page size (default ${spec.default}, max ${spec.max}).`);
const offsetParam = z.number().int().min(0).optional().describe('Number of items to skip (default 0).');

const SEARCH_TYPES = ENTITY_TYPES.filter((t) => t !== 'page') as [string, ...string[]];

export const MCP_INPUT_SCHEMAS = {
  get_company: z.object({ lang: LangParam.optional() }),
  list_products: z.object({
    ...langShape,
    category: z.enum(PRODUCT_CATEGORIES as unknown as [string, ...string[]]).optional().describe('Product category.'),
  }),
  get_product: z.object({ id: IdParam, ...langShape }),
  list_solutions: z.object({ ...langShape }),
  list_industries: z.object({ ...langShape }),
  list_integrations: z.object({
    ...langShape,
    category: optId('Integration category id, e.g. integration-category-accounting.'),
    product: optId('Product id, e.g. product-pos.'),
  }),
  get_integration: z.object({ id: IdParam, ...langShape }),
  list_case_studies: z.object({
    ...langShape,
    industry: optId('Industry id, e.g. industry-restaurants.'),
    product: optId('Product id, e.g. product-pos.'),
  }),
  get_case_study: z.object({ id: IdParam, ...langShape }),
  list_articles: z.object({
    ...langShape,
    topic: z.string().trim().min(1).max(80).optional().describe('Topic key, e.g. pos.'),
    limit: limitParam(LIMITS.articles),
    offset: offsetParam,
  }),
  get_faq: z.object({
    ...langShape,
    topic: z.string().trim().min(1).max(80).optional().describe('Topic key, e.g. pos, booking, general.'),
  }),
  get_support_resources: z.object({
    ...langShape,
    kind: z.enum(SUPPORT_KINDS as unknown as [string, ...string[]]).optional().describe('Resource kind.'),
  }),
  search_site: z.object({
    query: SearchQueryParam,
    ...langShape,
    type: z.array(z.enum(SEARCH_TYPES)).max(10).optional().describe('Restrict to these entity types.'),
    limit: limitParam(LIMITS.search),
    offset: offsetParam,
  }),
  submit_demo_request: DemoRequestToolSchema,
} as const;

/* ------------------------------------------------------------------------------------------ */
/* Registration                                                                                */
/* ------------------------------------------------------------------------------------------ */

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

function ok(body: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }] };
}

function errResult(body: unknown): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }], isError: true };
}

function run(fn: () => unknown): ToolResult {
  try {
    return ok(fn());
  } catch (e) {
    if (isAgentError(e)) return errResult(e.toBody());
    console.error(JSON.stringify({ event: 'mcp_tool_error', error: e instanceof Error ? e.name : 'unknown' }));
    return errResult(errorBody('internal_error', 'Unexpected server error.'));
  }
}

function langOf(v: string | undefined): LangOrAll {
  return parseLang(v) ?? 'sv';
}

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ACTION_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } as const;

function info(name: string): McpToolInfo {
  const t = MCP_TOOL_CATALOG.find((x) => x.name === name);
  if (!t) throw new Error(`MCP tool '${name}' missing from MCP_TOOL_CATALOG`);
  return t;
}

function meta(name: string) {
  const t = info(name);
  return {
    title: t.title,
    description: t.description,
    annotations: { title: t.title, ...(t.kind === 'read' ? READ_ANNOTATIONS : ACTION_ANNOTATIONS) },
  };
}

function clientInfo(ctx: unknown): { ip?: string; userAgent?: string } {
  const req = (ctx as { http?: { req?: Request } } | undefined)?.http?.req;
  if (!req) return {};
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = xff || req.headers.get('x-real-ip')?.trim() || undefined;
  const ua = req.headers.get('user-agent')?.slice(0, 300) || undefined;
  return { ip, userAgent: ua };
}

/** Register all 14 tools on an MCP server (mcp-handler `initializeServer` callback). */
export function registerCaspecoTools(server: McpServer): void {
  const S = MCP_INPUT_SCHEMAS;

  server.registerTool('get_company', { ...meta('get_company'), inputSchema: S.get_company }, async (a) =>
    run(() => getCompany(langOf(a.lang))),
  );

  server.registerTool('list_products', { ...meta('list_products'), inputSchema: S.list_products }, async (a) =>
    run(() => listProducts(langOf(a.lang), { category: a.category, include_untranslated: a.include_untranslated })),
  );

  server.registerTool('get_product', { ...meta('get_product'), inputSchema: S.get_product }, async (a) =>
    run(() => getProduct(a.id, langOf(a.lang), { include_untranslated: a.include_untranslated })),
  );

  server.registerTool('list_solutions', { ...meta('list_solutions'), inputSchema: S.list_solutions }, async (a) =>
    run(() => listSolutions(langOf(a.lang), { include_untranslated: a.include_untranslated })),
  );

  server.registerTool('list_industries', { ...meta('list_industries'), inputSchema: S.list_industries }, async (a) =>
    run(() => listIndustries(langOf(a.lang), { include_untranslated: a.include_untranslated })),
  );

  server.registerTool('list_integrations', { ...meta('list_integrations'), inputSchema: S.list_integrations }, async (a) =>
    run(() =>
      listIntegrations(langOf(a.lang), {
        category: a.category,
        product: a.product,
        include_untranslated: a.include_untranslated,
      }),
    ),
  );

  server.registerTool('get_integration', { ...meta('get_integration'), inputSchema: S.get_integration }, async (a) =>
    run(() => getIntegration(a.id, langOf(a.lang), { include_untranslated: a.include_untranslated })),
  );

  server.registerTool('list_case_studies', { ...meta('list_case_studies'), inputSchema: S.list_case_studies }, async (a) =>
    run(() =>
      listCaseStudies(langOf(a.lang), {
        industry: a.industry,
        product: a.product,
        include_untranslated: a.include_untranslated,
      }),
    ),
  );

  server.registerTool('get_case_study', { ...meta('get_case_study'), inputSchema: S.get_case_study }, async (a) =>
    run(() => getCaseStudy(a.id, langOf(a.lang), { include_untranslated: a.include_untranslated })),
  );

  server.registerTool('list_articles', { ...meta('list_articles'), inputSchema: S.list_articles }, async (a) =>
    run(() =>
      listArticles(langOf(a.lang), {
        topic: a.topic,
        limit: a.limit,
        offset: a.offset,
        include_untranslated: a.include_untranslated,
      }),
    ),
  );

  server.registerTool('get_faq', { ...meta('get_faq'), inputSchema: S.get_faq }, async (a) =>
    run(() => getFaq(langOf(a.lang), { topic: a.topic, include_untranslated: a.include_untranslated })),
  );

  server.registerTool('get_support_resources', { ...meta('get_support_resources'), inputSchema: S.get_support_resources }, async (a) =>
    run(() => getSupport(langOf(a.lang), { kind: a.kind, include_untranslated: a.include_untranslated })),
  );

  server.registerTool('search_site', { ...meta('search_site'), inputSchema: S.search_site }, async (a) =>
    run(() =>
      searchSite(a.query, langOf(a.lang), a.limit, {
        type: a.type,
        offset: a.offset,
        include_untranslated: a.include_untranslated,
      }),
    ),
  );

  server.registerTool(
    'submit_demo_request',
    { ...meta('submit_demo_request'), inputSchema: S.submit_demo_request },
    async (a, ctx) => {
      // Layer 3: submitDemoRequest re-checks consent (403) and re-validates with DemoRequestSchema.
      const outcome = await submitDemoRequest(a, { channel: 'mcp', ...clientInfo(ctx) });
      return outcome.ok ? ok(outcome.body) : errResult(outcome.body);
    },
  );
}

/** Discovery links for plain GET /mcp (browser visitors). */
export function mcpInfoDocument() {
  return {
    name: MCP_SERVER_NAME,
    version: API_VERSION,
    title: 'Caspeco MCP server',
    description:
      'Model Context Protocol server for caspeco.com: products, solutions, industries, integrations, case studies, articles, FAQ, support resources, search and a consent-gated demo request.',
    transport: 'streamable-http',
    endpoint: URLS.mcp,
    usage: 'POST JSON-RPC 2.0 messages to this URL (MCP Streamable HTTP, stateless). Plain GET returns this description.',
    tools: MCP_TOOL_CATALOG.map(({ name, title, kind }) => ({ name, title, kind })),
    docs: { openapi: URLS.openapi, api_index: URLS.apiIndex, llms_txt: URLS.llmsTxt },
  };
}
