/**
 * JSON Schema (draft 2020-12) bundle of the SERVED shapes (single-language `Flat<T>` items,
 * envelopes, errors, demo request). Served at GET /agent/v1/schema.json.
 * Hand-written to mirror lib/agent/types.ts; the DemoRequest schema is generated from zod.
 * `lang=all` items are the stored shape (with `locales`) and are described as `AllLangsItem`.
 */

import { z } from 'zod';
import { API_VERSION, absUrl, endpointPath } from './config';
import { LANGS } from './i18n';
import { DemoRequestToolSchema } from './schemas';
import { ENTITY_TYPES, PAGE_TYPES, PRODUCT_CATEGORIES, SUPPORT_KINDS } from './data';

type Schema = Record<string, unknown>;

const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });
const str = (extra: Schema = {}): Schema => ({ type: 'string', ...extra });
const url = (): Schema => ({ type: 'string', format: 'uri' });
const date = (): Schema => ({ type: 'string', format: 'date' });
const arr = (items: Schema): Schema => ({ type: 'array', items });
const ids = (): Schema => arr(ref('Id'));
const obj = (properties: Record<string, Schema>, required: string[] = [], extra: Schema = {}): Schema => ({
  type: 'object',
  properties,
  required,
  ...extra,
});

/** Fields added to every flattened top-level item. */
const flatFields: Record<string, Schema> = {
  id: ref('Id'),
  order: { type: 'number' },
  sources: arr(url()),
  lang: ref('Lang'),
  available_languages: arr(ref('Lang')),
  alternates: { type: 'object', propertyNames: ref('Lang'), additionalProperties: url() },
  api_url: url(),
  untranslated: { const: true },
};
const flatRequired = ['id', 'sources', 'lang', 'available_languages', 'alternates'];

function flatItem(props: Record<string, Schema>, required: string[]): Schema {
  return obj({ ...flatFields, ...props }, [...flatRequired, ...required]);
}

function listEnvelope(item: Schema, extra: Record<string, Schema> = {}, paginated = false): Schema {
  return obj(
    {
      meta: ref('Meta'),
      lang: ref('LangOrAll'),
      available_languages: arr(ref('Lang')),
      count: { type: 'integer', minimum: 0 },
      ...(paginated ? { pagination: ref('Pagination') } : {}),
      ...extra,
      items: arr({ anyOf: [item, ref('AllLangsItem')] }),
    },
    ['meta', 'lang', 'available_languages', 'count', 'items', ...(paginated ? ['pagination'] : []), ...Object.keys(extra)],
  );
}

function itemEnvelope(item: Schema): Schema {
  return obj(
    { meta: ref('Meta'), lang: ref('LangOrAll'), available_languages: arr(ref('Lang')), item: { anyOf: [item, ref('AllLangsItem')] } },
    ['meta', 'lang', 'available_languages', 'item'],
  );
}

let cached: Schema | null = null;

export function buildJsonSchemaBundle(): Schema {
  if (cached) return cached;
  const feature = obj({ name: str(), description: str() }, ['name', 'description']);
  const nestedUntranslated = { untranslated: { const: true } };

  const defs: Record<string, Schema> = {
    Id: str({ pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', maxLength: 120 }),
    Lang: { enum: [...LANGS] },
    LangOrAll: { enum: [...LANGS, 'all'] },
    EntityType: { enum: [...ENTITY_TYPES] },
    Meta: obj(
      {
        api_version: str(),
        dataset_version: str(),
        date_modified: date(),
        generated_at: str({ format: 'date-time' }),
        self: url(),
        openapi: url(),
        agent_page: url(),
        terms: url(),
      },
      ['api_version', 'dataset_version', 'date_modified', 'generated_at', 'self', 'openapi', 'agent_page', 'terms'],
    ),
    Pagination: obj(
      { total: { type: 'integer' }, limit: { type: 'integer' }, offset: { type: 'integer' }, next: { type: ['string', 'null'], format: 'uri' } },
      ['total', 'limit', 'offset', 'next'],
    ),
    AllLangsItem: obj(
      {
        id: ref('Id'),
        locales: { type: 'object', propertyNames: ref('Lang'), additionalProperties: { type: 'object' } },
        sources: arr(url()),
        available_languages: arr(ref('Lang')),
        alternates: { type: 'object', propertyNames: ref('Lang'), additionalProperties: url() },
        api_url: url(),
      },
      ['id', 'locales', 'available_languages', 'alternates'],
      { description: 'lang=all: stored item with per-language `locales` plus discovery fields.' },
    ),
    Company: flatItem(
      {
        name: str(),
        legal_name: str(),
        org_number: str(),
        url: url(),
        logo: url(),
        founded: obj({ year: { type: 'integer' }, source: url() }, ['year', 'source']),
        hq: obj({ street: str(), postal_code: str(), city: str(), region: str(), country: str(), source: url() }, ['city', 'country']),
        markets: arr(obj({ country: str(), languages: arr(ref('Lang')), since: { type: 'integer' }, source: url() }, ['country', 'languages'])),
        offices: arr(
          obj(
            { id: ref('Id'), kind: { enum: ['headquarters', 'office'] }, name: str(), address: { type: 'object' }, phone: str(), email: str(), source: url() },
            ['id', 'kind', 'address', 'source'],
          ),
        ),
        contact_channels: arr(
          obj(
            {
              id: ref('Id'),
              market: str(),
              purpose: { enum: ['sales', 'support', 'general', 'billing', 'press', 'careers', 'partners', 'privacy'] },
              kind: { enum: ['email', 'phone', 'form', 'web', 'chat'] },
              value: str(),
              label: str(),
              hours: str(),
              source: url(),
              ...nestedUntranslated,
            },
            ['id', 'market', 'purpose', 'kind', 'value', 'source'],
          ),
        ),
        socials: arr(obj({ platform: str(), url: url(), market: str() }, ['platform', 'url'])),
        facts: arr(
          obj(
            { id: ref('Id'), value: { type: ['string', 'number'] }, unit: str(), as_of: date(), statement: str(), source: url(), ...nestedUntranslated },
            ['id', 'statement', 'source'],
          ),
        ),
        leadership: arr(obj({ id: ref('Id'), name: str(), linkedin: url(), role_note: str(), title: str(), source: url(), ...nestedUntranslated }, ['id', 'name', 'title', 'source'])),
        tagline: str(),
        description: str({ maxLength: 2000 }),
        quick_answer: arr(str()),
        pricing_policy: obj({ summary: str(), url: url() }, ['summary']),
        contact_url: url(),
        careers_url: url(),
        about_url: url(),
      },
      ['name', 'url', 'hq', 'markets', 'offices', 'contact_channels', 'socials', 'facts', 'description', 'quick_answer', 'pricing_policy', 'contact_url'],
    ),
    Product: flatItem(
      {
        category: { enum: [...PRODUCT_CATEGORIES] },
        parent_id: ref('Id'),
        related: { type: 'object', additionalProperties: ids() },
        name: str(),
        summary: str({ maxLength: 300 }),
        description: str({ maxLength: 2000 }),
        features: arr(feature),
        url: url(),
      },
      ['category', 'name', 'summary', 'features', 'url'],
    ),
    Solution: flatItem(
      {
        product_ids: ids(),
        industry_ids: ids(),
        related: { type: 'object', additionalProperties: ids() },
        name: str(),
        summary: str({ maxLength: 300 }),
        description: str({ maxLength: 2000 }),
        benefits: arr(str()),
        url: url(),
      },
      ['product_ids', 'name', 'summary', 'url'],
    ),
    Industry: flatItem(
      { product_ids: ids(), solution_ids: ids(), case_study_ids: ids(), name: str(), summary: str({ maxLength: 300 }), description: str(), url: url() },
      ['product_ids', 'name', 'summary', 'url'],
    ),
    IntegrationCategory: flatItem({ name: str(), summary: str(), url: url() }, ['name']),
    Integration: flatItem(
      { category_ids: ids(), product_ids: ids(), partner_website: url(), name: str(), summary: str({ maxLength: 300 }), url: url() },
      ['category_ids', 'product_ids', 'name', 'summary', 'url'],
    ),
    CaseStudy: flatItem(
      {
        customer: obj({ name: str(), website: url(), country: str(), city: str() }, ['name']),
        industry_ids: ids(),
        product_ids: ids(),
        published: date(),
        title: str(),
        summary: str({ maxLength: 300 }),
        results: arr(obj({ metric: str(), value: str({ description: 'As published; never computed.' }), context: str() }, ['metric', 'value'])),
        quote: obj({ text: str(), author: str(), role: str() }, ['text']),
        url: url(),
      },
      ['customer', 'industry_ids', 'product_ids', 'title', 'summary', 'results', 'url'],
    ),
    Article: flatItem(
      { topics: arr(str()), product_ids: ids(), title: str(), summary: str({ maxLength: 300 }), url: url(), date: date(), date_kind: { enum: ['published', 'lastmod'] } },
      ['title', 'summary', 'url', 'date', 'date_kind'],
    ),
    FaqItem: flatItem({ topic: str(), product_ids: ids(), q: str(), a: str(), source_url: url() }, ['topic', 'q', 'a', 'source_url']),
    SupportResource: flatItem(
      { kind: { enum: [...SUPPORT_KINDS] }, audience: { enum: ['customer', 'developer', 'prospect'] }, name: str(), description: str(), url: url() },
      ['kind', 'name', 'description', 'url'],
    ),
    PageEntry: obj(
      {
        url: url(),
        lang: ref('Lang'),
        type: { enum: [...PAGE_TYPES] },
        title: str(),
        group_id: ref('Id'),
        entity_id: ref('Id'),
        lastmod: date(),
        excluded: { type: 'boolean' },
        excluded_reason: { enum: ['duplicate', 'campaign', 'thank-you', 'other'] },
        removed: { type: 'boolean' },
        removed_on: date(),
      },
      ['url', 'lang', 'type', 'title', 'group_id'],
    ),
    SearchHit: obj(
      { id: ref('Id'), type: ref('EntityType'), lang: ref('Lang'), title: str(), summary: str(), url: url(), api_url: url(), score: { type: 'number', minimum: 0, maximum: 1 } },
      ['id', 'type', 'lang', 'title', 'url', 'score'],
    ),
    ErrorResponse: obj(
      {
        error: obj(
          {
            code: {
              enum: [
                'invalid_lang',
                'invalid_parameter',
                'invalid_json',
                'validation_failed',
                'invalid_signature',
                'consent_required',
                'not_found',
                'method_not_allowed',
                'payload_too_large',
                'unsupported_media_type',
                'rate_limited',
                'internal_error',
                'upstream_error',
                'not_configured',
              ],
            },
            message: str(),
            details: arr(obj({ path: str(), message: str() }, ['path', 'message'])),
          },
          ['code', 'message'],
        ),
      },
      ['error'],
    ),
    // Generated from the tool schema, which omits the undocumented honeypot field.
    DemoRequest: z.toJSONSchema(DemoRequestToolSchema, { io: 'input', target: 'draft-2020-12', unrepresentable: 'any' }) as Schema,
    DemoRequestResponse: obj(
      { status: { const: 'received' }, lead_id: str({ pattern: '^caspeco-lead-\\d{4}-[0-9A-F]{8}$' }), received_at: str({ format: 'date-time' }), message: str(), next_step: str() },
      ['status', 'lead_id', 'received_at', 'message', 'next_step'],
    ),
  };

  defs.CompanyResponse = itemEnvelope(ref('Company'));
  defs.ProductListResponse = listEnvelope(ref('Product'));
  defs.ProductResponse = itemEnvelope(ref('Product'));
  defs.SolutionListResponse = listEnvelope(ref('Solution'));
  defs.IndustryListResponse = listEnvelope(ref('Industry'));
  defs.IntegrationListResponse = listEnvelope(ref('Integration'), {
    categories: arr({ anyOf: [ref('IntegrationCategory'), ref('AllLangsItem')] }),
  });
  defs.IntegrationResponse = itemEnvelope(ref('Integration'));
  defs.CaseStudyListResponse = listEnvelope(ref('CaseStudy'));
  defs.CaseStudyResponse = itemEnvelope(ref('CaseStudy'));
  defs.ArticleListResponse = listEnvelope(ref('Article'), {}, true);
  defs.FaqListResponse = listEnvelope(ref('FaqItem'));
  defs.SupportListResponse = listEnvelope(ref('SupportResource'));
  defs.PageListResponse = obj(
    {
      meta: ref('Meta'),
      lang: ref('LangOrAll'),
      available_languages: arr(ref('Lang')),
      count: { type: 'integer' },
      pagination: ref('Pagination'),
      items: arr(ref('PageEntry')),
    },
    ['meta', 'lang', 'available_languages', 'count', 'pagination', 'items'],
  );
  defs.SearchResponse = obj(
    {
      meta: ref('Meta'),
      lang: ref('LangOrAll'),
      available_languages: arr(ref('Lang')),
      count: { type: 'integer' },
      pagination: ref('Pagination'),
      query: str(),
      items: arr(ref('SearchHit')),
    },
    ['meta', 'lang', 'available_languages', 'count', 'pagination', 'query', 'items'],
  );

  cached = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: absUrl(endpointPath('schema')),
    title: 'Caspeco agent API – served data shapes',
    description:
      'JSON Schemas of the responses of https://www.caspeco.com/agent/v1/*.json and the MCP tools (same envelopes). ' +
      'Single-language responses use the flattened item schemas; lang=all returns AllLangsItem.',
    version: API_VERSION,
    $defs: defs,
  };
  return cached;
}
