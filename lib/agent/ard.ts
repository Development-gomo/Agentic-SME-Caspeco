/**
 * ARD manifest (/.well-known/ard.json) and MCP Server Card (/.well-known/mcp/server-card.json).
 *
 * ARD: Agentic Resource Discovery v0.91 (research/ard/ARD-NOTES.md, schema research/ard/ard-entry.schema.json).
 * Server Card: MCP "Server Cards" extension (SEP-2127, repo modelcontextprotocol/ext-server-card, experimental).
 *   The card describes identity + remote transport only; tools are listed at runtime via `tools/list`.
 *   Because we want the tool list discoverable up front, it is added under the namespaced `_meta` key
 *   `com.caspeco/tools` (the extension point the spec reserves for vendor data).
 */

import {
  API_VERSION,
  AGENT_PAGE_URLS,
  DATASET,
  DEVELOPER_PORTAL_URL,
  MCP_SERVER_NAME,
  URLS,
  absUrl,
} from './config';
import { LANGS, type Lang } from './i18n';
import { MCP_TOOL_CATALOG } from './mcp-catalog';

export const ARD_PATH = '/.well-known/ard.json';
export const SERVER_CARD_PATH = '/.well-known/mcp/server-card.json';
export const ARD_URL = absUrl(ARD_PATH);
export const SERVER_CARD_URL = absUrl(SERVER_CARD_PATH);

export const OPENAPI_MEDIA_TYPE = 'application/vnd.oai.openapi+json;version=3.1';
export const SERVER_CARD_MEDIA_TYPE = 'application/mcp-server-card+json';
export const SERVER_CARD_SCHEMA = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json';

const PUBLISHER = 'www.caspeco.com';
const urn = (name: string) => `urn:air:${PUBLISHER}:${name}`;
const UPDATED_AT = `${DATASET.dateModified}T00:00:00Z`;

export interface ArdEntryOut {
  identifier: string;
  displayName: string;
  type: string;
  url: string;
  description: string;
  tags: string[];
  version?: string;
  updatedAt: string;
  representativeQueries: string[];
  capabilities?: string[];
  metadata?: Record<string, string | number | boolean | null>;
}

export function buildArdManifest(): { entries: ArdEntryOut[] } {
  const alternates: Record<string, string> = {};
  for (const l of LANGS as readonly Lang[]) alternates[`agent_page_${l}`] = AGENT_PAGE_URLS[l];

  const entries: ArdEntryOut[] = [
    {
      identifier: urn('caspeco-mcp-server'),
      displayName: 'Caspeco MCP server',
      type: SERVER_CARD_MEDIA_TYPE,
      url: SERVER_CARD_URL,
      description:
        'Remote MCP server (Streamable HTTP, no authentication) for Caspeco hospitality software: products, solutions, industries, integrations, customer cases, articles, FAQ, support resources, search and a consent-gated demo request.',
      tags: ['mcp', 'hospitality', 'restaurant', 'pos', 'booking', 'agent-actionable'],
      version: API_VERSION,
      updatedAt: UPDATED_AT,
      capabilities: MCP_TOOL_CATALOG.map((t) => t.name),
      representativeQueries: [
        'Which POS and booking software does Caspeco offer for restaurants?',
        'Which systems does Caspeco integrate with?',
        'Show Caspeco customer case studies for cafes and bars',
        'Request a Caspeco demo for my restaurant',
      ],
      metadata: { endpoint: URLS.mcp, transport: 'streamable-http', authentication: 'none' },
    },
    {
      identifier: urn('caspeco-rest-api'),
      displayName: 'Caspeco public REST API (agent layer)',
      type: OPENAPI_MEDIA_TYPE,
      url: URLS.openapi,
      description:
        'OpenAPI 3.1 description of the read-only JSON API at /agent/v1 (company, products, solutions, industries, integrations, case studies, articles, FAQ, support, pages, search) plus a consent-gated demo-request POST. Six languages.',
      tags: ['openapi', 'rest', 'json', 'hospitality', 'multilingual', 'agent-actionable'],
      version: API_VERSION,
      updatedAt: UPDATED_AT,
      representativeQueries: [
        'Get Caspeco product information as JSON',
        'Search Caspeco content for table booking',
        'List Caspeco integrations by category',
        'Submit a demo request to Caspeco on behalf of a user',
      ],
      metadata: { base_url: absUrl('/agent/v1'), index: URLS.apiIndex },
    },
    {
      identifier: urn('caspeco-api-catalog'),
      displayName: 'Caspeco API catalog',
      type: 'application/linkset+json',
      url: URLS.wellKnownApiCatalog,
      description:
        'RFC 9727 API catalog (linkset) listing the Caspeco agent REST API, MCP server and the external developer portal. An APIs.json 0.16 version is available at /api-catalog.json.',
      tags: ['api-catalog', 'rfc9727', 'linkset', 'discovery'],
      updatedAt: UPDATED_AT,
      representativeQueries: [
        'What APIs does Caspeco publish?',
        'Where is the Caspeco OpenAPI description?',
        'Does Caspeco have an MCP server?',
      ],
      metadata: { apis_json: URLS.apiCatalog },
    },
    {
      identifier: urn('caspeco-llms-txt'),
      displayName: 'Caspeco llms.txt',
      type: 'text/plain',
      url: URLS.llmsTxt,
      description:
        'llms.txt overview of caspeco.com in six languages: products, solutions, industries, selected customer cases, integrations, support and machine-readable resources.',
      tags: ['llms.txt', 'markdown', 'overview', 'multilingual'],
      updatedAt: UPDATED_AT,
      representativeQueries: [
        'Give me an overview of Caspeco and its products',
        'What languages is the Caspeco website available in?',
      ],
    },
    {
      identifier: urn('caspeco-llms-full-txt'),
      displayName: 'Caspeco llms-full.txt',
      type: 'text/plain',
      url: URLS.llmsFullTxt,
      description:
        'Full-text Markdown edition of Caspeco content in all six languages: products with features, solutions, industries, FAQ, customer cases with results, integrations, articles and support.',
      tags: ['llms-full.txt', 'markdown', 'faq', 'case-studies', 'multilingual'],
      updatedAt: UPDATED_AT,
      representativeQueries: [
        'What features does the Caspeco POS system have?',
        'Frequently asked questions about Caspeco booking and staff software',
        'What results have Caspeco customers reported?',
      ],
    },
    {
      identifier: urn('caspeco-agent-page'),
      displayName: 'Caspeco agent page',
      type: 'text/html',
      url: AGENT_PAGE_URLS.sv,
      description:
        'Machine-readable HTML overview of Caspeco for AI agents with JSON-LD, one page per language (Swedish at /agent, English at /en/agent, and /no, /fr, /frbg, /nl). Anchors use stable ids such as product-pos.',
      tags: ['html', 'json-ld', 'agent-page', 'multilingual'],
      updatedAt: UPDATED_AT,
      representativeQueries: [
        'Caspeco company overview for AI agents',
        'How do I contact Caspeco sales?',
        'Caspeco products and customer cases in Norwegian',
      ],
      metadata: { language: 'sv-SE', ...alternates },
    },
    {
      identifier: urn('caspeco-developer-portal'),
      displayName: 'Caspeco developer portal',
      type: 'text/html',
      url: DEVELOPER_PORTAL_URL,
      description:
        'Documentation for Caspeco product APIs (booking, analytics, payments). External site; the APIs require authentication and are for Caspeco customers and partners.',
      tags: ['developer-portal', 'api-docs', 'booking-api', 'analytics-api', 'authentication-required'],
      updatedAt: UPDATED_AT,
      representativeQueries: [
        'Caspeco booking API documentation',
        'How do I authenticate against the Caspeco API?',
        'Caspeco analytics API for restaurants',
      ],
      metadata: { authentication: 'required', operator: 'Caspeco' },
    },
  ];
  return { entries };
}

export function buildServerCard() {
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: `com.caspeco/${MCP_SERVER_NAME}`,
    title: 'Caspeco',
    version: API_VERSION,
    description: 'Caspeco hospitality software: products, integrations, cases, FAQ and consent-gated demo requests.',
    websiteUrl: absUrl('/en/agent'),
    remotes: [
      {
        type: 'streamable-http',
        url: URLS.mcp,
        supportedProtocolVersions: ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'],
      },
    ],
    _meta: {
      'com.caspeco/tools': MCP_TOOL_CATALOG.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        kind: t.kind,
      })),
      'com.caspeco/authentication': 'none',
      'com.caspeco/openapi': URLS.openapi,
      'com.caspeco/terms': URLS.aiTxt,
    },
  };
}
