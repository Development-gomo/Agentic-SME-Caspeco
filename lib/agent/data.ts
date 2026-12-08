/**
 * Data loader for the Caspeco agent layer: static JSON imports (bundled by Next/Vercel),
 * localization (flattening per research/data-model.md §3–4), filters, sorting, pagination and search.
 *
 * Used by: REST route handlers (app/agent/v1/**), MCP tools (lib/agent/mcp-tools.ts),
 * agent pages (app/[lang]/agent/**), llms.txt and other discovery routes.
 *
 * Errors: functions THROW `AgentError` (lib/agent/errors.ts) for 400 invalid_parameter and
 * 404 not_found. Callers with valid input (agent pages) never see them.
 *
 * All functions are synchronous and pure over the bundled dataset (safe to `await`).
 */

import companyFile from '../../agent-data/company.json';
import productsFile from '../../agent-data/products.json';
import solutionsFile from '../../agent-data/solutions.json';
import industriesFile from '../../agent-data/industries.json';
import integrationCategoriesFile from '../../agent-data/integration-categories.json';
import integrationsFile from '../../agent-data/integrations.json';
import caseStudiesFile from '../../agent-data/case-studies.json';
import articlesFile from '../../agent-data/articles.json';
import faqFile from '../../agent-data/faq.json';
import supportFile from '../../agent-data/support.json';
import pagesFile from '../../agent-data/pages.json';

import {
  AGENT_PAGE_URLS,
  API_VERSION,
  DATASET,
  DATA_FILES,
  HOME_URLS,
  LIMITS,
  URLS,
  absUrl,
  endpointPath,
  itemUrl,
  type EndpointKey,
  type ItemEndpointStem,
} from './config';
import { AgentError } from './errors';
import { BCP47, DEFAULT_LANG, LANGS, fallbackChain, type Lang, type LangOrAll } from './i18n';
import type {
  Article,
  ArticleListResponse,
  CaseStudy,
  CaseStudyListResponse,
  CaseStudyResponse,
  Company,
  CompanyResponse,
  DataFile,
  DataFileMeta,
  EntityType,
  FaqItem,
  FaqListResponse,
  Industry,
  IndustryListResponse,
  Integration,
  IntegrationCategory,
  IntegrationListResponse,
  IntegrationResponse,
  ItemResponse,
  ListResponse,
  Meta,
  PageEntry,
  PageListResponse,
  PageType,
  Pagination,
  Product,
  ProductCategory,
  ProductListResponse,
  ProductResponse,
  SearchHit,
  SearchResponse,
  Solution,
  SolutionListResponse,
  SupportKind,
  SupportListResponse,
  SupportResource,
} from './types';

/* ------------------------------------------------------------------------------------------ */
/* Raw files                                                                                   */
/* ------------------------------------------------------------------------------------------ */

/** Data files keyed by the stem of their file name (`agent-data/{stem}.json`). */
interface FilesByStem {
  company: DataFile<Company>;
  products: DataFile<Product>;
  solutions: DataFile<Solution>;
  industries: DataFile<Industry>;
  integrations: DataFile<Integration>;
  'integration-categories': DataFile<IntegrationCategory>;
  'case-studies': DataFile<CaseStudy>;
  articles: DataFile<Article>;
  faq: DataFile<FaqItem>;
  support: DataFile<SupportResource>;
  pages: DataFile<PageEntry>;
}

/** `DATA_FILES` key (config.ts) -> file stem, e.g. 'integrationCategories' -> 'integration-categories'. */
type StemOf<K extends keyof typeof DATA_FILES> = (typeof DATA_FILES)[K] extends `${infer S}.json` ? S : never;
type DataFileStem = StemOf<keyof typeof DATA_FILES>;

/**
 * Every accepted `getRaw()` key -> its `{ meta, items }` type:
 * - the `DATA_FILES` keys from config.ts (primary: 'company', 'integrationCategories', 'caseStudies', ...),
 * - the file stems ('integration-categories', 'case-studies', ...) as aliases,
 * - 'meta': synthesized aggregate of the per-file `meta` blocks; `items` is always empty. There is no
 *   agent-data/meta.json (removed in the 2026-12-04 review): `DATASET` in config.ts is the single source of
 *   the dataset version and `dateModified`, and each file's own `meta.generated_at` records its harvest time.
 */
export type RawDataFiles = { [K in keyof typeof DATA_FILES]: FilesByStem[StemOf<K> & keyof FilesByStem] } & FilesByStem & {
  meta: DataFile<never>;
};

export type DataFileKey = keyof RawDataFiles;

/* Compile-time guard: the stems above == the DATA_FILES file names in config.ts. */
type Expect<T extends true> = T;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type DataFileKeysMatchConfig = Expect<Same<keyof FilesByStem, DataFileStem>>;

const STEM_BY_KEY = Object.fromEntries(
  Object.entries(DATA_FILES).map(([k, file]) => [k, file.replace(/\.json$/, '')]),
) as Record<keyof typeof DATA_FILES, keyof FilesByStem>;

const FILES: FilesByStem = {
  company: companyFile as unknown as DataFile<Company>,
  products: productsFile as unknown as DataFile<Product>,
  solutions: solutionsFile as unknown as DataFile<Solution>,
  industries: industriesFile as unknown as DataFile<Industry>,
  integrations: integrationsFile as unknown as DataFile<Integration>,
  'integration-categories': integrationCategoriesFile as unknown as DataFile<IntegrationCategory>,
  'case-studies': caseStudiesFile as unknown as DataFile<CaseStudy>,
  articles: articlesFile as unknown as DataFile<Article>,
  faq: faqFile as unknown as DataFile<FaqItem>,
  support: supportFile as unknown as DataFile<SupportResource>,
  pages: pagesFile as unknown as DataFile<PageEntry>,
};

let metaFileCache: DataFile<never> | null = null;
function aggregateMetaFile(): DataFile<never> {
  if (metaFileCache) return metaFileCache;
  const metas = Object.values(FILES).map((f) => f.meta);
  const sources = new Set<string>();
  for (const m of metas) for (const s of m?.sources ?? []) sources.add(s);
  metaFileCache = {
    meta: { version: DATASET.version, generated_at: latestGeneratedAt(), sources: [...sources] },
    items: [],
  };
  return metaFileCache;
}

/**
 * Parsed data file `{ meta, items }` (stored shape, with `locales`).
 * Keys: the `DATA_FILES` keys of config.ts (e.g. 'integrationCategories'), or the file stem
 * (e.g. 'integration-categories'). `getRaw('meta')` is synthesized. Unknown keys throw.
 */
export function getRaw<K extends DataFileKey>(key: K): RawDataFiles[K] {
  if (key === 'meta') return aggregateMetaFile() as RawDataFiles[K];
  const stem = (key in FILES ? key : STEM_BY_KEY[key as keyof typeof DATA_FILES]) as keyof FilesByStem | undefined;
  const file = stem ? FILES[stem] : undefined;
  if (!file) throw new Error(`getRaw: unknown data file key '${String(key)}'`);
  return file as RawDataFiles[K];
}

function latestGeneratedAt(): string {
  let latest = '';
  for (const f of Object.values(FILES)) {
    const g = f.meta?.generated_at ?? '';
    if (g > latest) latest = g;
  }
  return latest || `${DATASET.dateModified}T00:00:00Z`;
}

/**
 * Dataset release info. `version` and `dateModified` always come from `DATASET` in config.ts (the single
 * date source, bumped on every data release); `generated_at` is the newest per-file `meta.generated_at`.
 */
export function datasetMeta(): {
  version: string;
  dateModified: string;
  generated_at: string;
  /** Per-file meta, keyed by the DATA_FILES keys of config.ts. */
  files: Record<keyof typeof DATA_FILES, DataFileMeta>;
} {
  const files = Object.fromEntries(
    Object.entries(STEM_BY_KEY).map(([k, stem]) => [k, FILES[stem].meta]),
  ) as Record<keyof typeof DATA_FILES, DataFileMeta>;
  return { version: DATASET.version, dateModified: DATASET.dateModified, generated_at: latestGeneratedAt(), files };
}

/* ------------------------------------------------------------------------------------------ */
/* Localization                                                                                */
/* ------------------------------------------------------------------------------------------ */

/**
 * Pick the value for `lang` from a locales map.
 * - `fallback` (default true): walk `fallbackChain(lang)` (data-model §3); false = exact language only.
 * - Returns null when nothing matches.
 */
export function pickLocale<T>(
  locales: Partial<Record<Lang, T>> | null | undefined,
  lang: Lang,
  opts: { fallback?: boolean } = {},
): { value: T; lang: Lang; untranslated: boolean } | null {
  if (!locales) return null;
  const chain = opts.fallback === false ? [lang] : fallbackChain(lang);
  for (const l of chain) {
    const v = locales[l];
    if (v != null) return { value: v, lang: l, untranslated: l !== lang };
  }
  return null;
}

type Obj = Record<string, unknown>;
type LocalesMap = Partial<Record<Lang, Obj>>;
interface AnyEntity {
  id: string;
  order?: number;
  locales: LocalesMap;
  sources?: string[];
  [k: string]: unknown;
}

function isPlainObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Keys of `locales` in LANGS order. */
export function availableLanguages(locales: Partial<Record<Lang, unknown>> | null | undefined): Lang[] {
  if (!locales) return [];
  return LANGS.filter((l) => locales[l] != null);
}

/** `{ lang: locales[lang].url ?? locales[lang].source_url }` for each available language. */
export function alternatesOf(locales: Partial<Record<Lang, unknown>> | null | undefined): Partial<Record<Lang, string>> {
  const out: Partial<Record<Lang, string>> = {};
  if (!locales) return out;
  for (const l of availableLanguages(locales)) {
    const v = locales[l];
    if (isPlainObject(v)) {
      const u = typeof v.url === 'string' ? v.url : typeof v.source_url === 'string' ? v.source_url : undefined;
      if (u) out[l] = u;
    }
  }
  return out;
}

const DROP = Symbol('drop');

/** Flatten nested localized objects (always with fallback). Objects whose `locales` has no language are dropped. */
function flattenNested(value: unknown, lang: Lang): unknown {
  if (Array.isArray(value)) {
    return value.map((v) => flattenNested(v, lang)).filter((v) => v !== DROP);
  }
  if (!isPlainObject(value)) return value;
  if ('locales' in value && isPlainObject(value.locales)) {
    const pick = pickLocale(value.locales as LocalesMap, lang, { fallback: true });
    if (!pick) return DROP;
    const out: Obj = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'locales') continue;
      const f = flattenNested(v, lang);
      if (f !== DROP) out[k] = f;
    }
    Object.assign(out, flattenNested(pick.value, lang) as Obj);
    if (pick.untranslated) out.untranslated = true;
    return out;
  }
  const out: Obj = {};
  for (const [k, v] of Object.entries(value)) {
    const f = flattenNested(v, lang);
    if (f !== DROP) out[k] = f;
  }
  return out;
}

/**
 * Flatten one top-level entity for language `lang` (data-model §4.A). Returns null when the item
 * is not available in `lang` and `includeUntranslated` is false.
 */
export function flattenEntity<T>(
  item: T,
  lang: Lang,
  opts: { includeUntranslated?: boolean; apiUrl?: string } = {},
): Obj | null {
  const e = item as unknown as AnyEntity;
  const pick = pickLocale(e.locales, lang, { fallback: !!opts.includeUntranslated });
  if (!pick) return null;
  const out: Obj = {};
  for (const [k, v] of Object.entries(e)) {
    if (k === 'locales') continue;
    const f = flattenNested(v, lang);
    if (f !== DROP) out[k] = f;
  }
  Object.assign(out, flattenNested(pick.value, lang) as Obj);
  out.lang = pick.lang;
  out.available_languages = availableLanguages(e.locales);
  out.alternates = alternatesOf(e.locales);
  if (opts.apiUrl) out.api_url = opts.apiUrl;
  if (pick.untranslated) out.untranslated = true;
  return out;
}

/** `lang=all` shape (data-model §4.B): stored item + available_languages, alternates, api_url. */
export function toAllLangs<T>(item: T, apiUrl?: string): Obj {
  const e = item as unknown as AnyEntity;
  const out: Obj = { ...e, available_languages: availableLanguages(e.locales), alternates: alternatesOf(e.locales) };
  if (apiUrl) out.api_url = apiUrl;
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* Envelope helpers                                                                            */
/* ------------------------------------------------------------------------------------------ */

type QueryValue = string | number | boolean | readonly string[] | undefined | null;

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Canonical URL for a path + ordered query params (undefined/null/false/empty skipped). */
export function selfUrl(path: string, params: ReadonlyArray<readonly [string, QueryValue]> = []): string {
  const sp = new URLSearchParams();
  for (const [k, v] of params) {
    if (v === undefined || v === null || v === false || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length) sp.set(k, v.join(','));
    } else {
      sp.set(k, String(v));
    }
  }
  const q = sp.toString();
  return absUrl(path) + (q ? `?${q}` : '');
}

/** Envelope `meta` block. */
export function buildMeta(self: string, lang: LangOrAll): Meta {
  return {
    api_version: API_VERSION,
    dataset_version: DATASET.version,
    date_modified: DATASET.dateModified,
    generated_at: nowIso(),
    self,
    openapi: URLS.openapi,
    agent_page: AGENT_PAGE_URLS[lang === 'all' ? DEFAULT_LANG : lang],
    terms: URLS.aiTxt,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Options                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export interface BaseOptions {
  /** Return items missing in `lang` in a fallback language (marked untranslated). Ignored for lang=all. */
  include_untranslated?: boolean;
}
export interface PageOptions {
  limit?: number;
  offset?: number;
}
export interface ProductFilters extends BaseOptions {
  category?: string;
}
export interface IntegrationFilters extends BaseOptions {
  /** Integration category id. */
  category?: string;
  /** Product id. */
  product?: string;
}
export interface CaseStudyFilters extends BaseOptions {
  industry?: string;
  product?: string;
}
export interface ArticleFilters extends BaseOptions, PageOptions {
  topic?: string;
}
export interface FaqFilters extends BaseOptions {
  topic?: string;
}
export interface SupportFilters extends BaseOptions {
  kind?: string;
}
export interface PageFilters extends PageOptions {
  type?: string;
  include_excluded?: boolean;
}
export interface SearchOptions extends BaseOptions {
  /** Entity types (array or comma-separated string). */
  type?: string | readonly string[];
  offset?: number;
}

export const PRODUCT_CATEGORIES: readonly ProductCategory[] = ['pos', 'booking', 'staff', 'analytics', 'ai', 'hardware', 'other'];
export const SUPPORT_KINDS: readonly SupportKind[] = [
  'support',
  'help-center',
  'login',
  'developer-portal',
  'api-docs',
  'documents',
  'status',
  'other',
];
export const PAGE_TYPES: readonly PageType[] = [
  'home',
  'product',
  'solution',
  'industry',
  'integration',
  'integration-category',
  'case-study',
  'article',
  'listing',
  'support',
  'contact',
  'about',
  'careers',
  'legal',
  'agent',
  'campaign',
  'thank-you',
  'landing',
  'feature',
  'other',
];
export const ENTITY_TYPES: readonly EntityType[] = [
  'company',
  'product',
  'solution',
  'industry',
  'integration-category',
  'integration',
  'case-study',
  'article',
  'faq',
  'support',
  'page',
];

function assertEnum<T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T | undefined {
  if (value === undefined || value === '') return undefined;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new AgentError('invalid_parameter', `Invalid ${name} '${value.slice(0, 60)}'. Use one of: ${allowed.join(', ')}.`);
  }
  return value as T;
}

function resolvePage(
  opts: PageOptions,
  spec: { default: number; max: number },
): { limit: number; offset: number } {
  const limit = opts.limit ?? spec.default;
  const offset = opts.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > spec.max) {
    throw new AgentError('invalid_parameter', `limit must be an integer between 1 and ${spec.max}.`);
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new AgentError('invalid_parameter', 'offset must be an integer of 0 or more.');
  }
  return { limit, offset };
}

function paginate<T>(
  all: T[],
  page: { limit: number; offset: number },
  urlFor: (offset: number) => string,
): { items: T[]; pagination: Pagination } {
  const items = all.slice(page.offset, page.offset + page.limit);
  const nextOffset = page.offset + page.limit;
  return {
    items,
    pagination: {
      total: all.length,
      limit: page.limit,
      offset: page.offset,
      next: nextOffset < all.length ? urlFor(nextOffset) : null,
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Generic list / item                                                                         */
/* ------------------------------------------------------------------------------------------ */

const ITEM_STEM: Partial<Record<EntityType, ItemEndpointStem>> = {
  product: 'products',
  integration: 'integrations',
  'case-study': 'case-studies',
};

/** Item endpoint URL for products, integrations and case studies; undefined otherwise. */
export function apiUrlFor(type: EntityType, id: string): string | undefined {
  const stem = ITEM_STEM[type];
  return stem ? itemUrl(stem, id) : undefined;
}

function nameOf(o: Obj): string {
  const v = o.name ?? o.title ?? o.q ?? '';
  return typeof v === 'string' ? v : String(v);
}

function sortDefault(rows: { item: AnyEntity; served: Obj }[], lang: LangOrAll): void {
  const l: Lang = lang === 'all' ? DEFAULT_LANG : lang;
  const collator = new Intl.Collator(BCP47[l], { sensitivity: 'base' });
  const label = (r: { item: AnyEntity; served: Obj }) =>
    lang === 'all' ? nameOf(pickLocale(r.item.locales, l)?.value ?? {}) : nameOf(r.served);
  rows.sort((a, b) => {
    const oa = typeof a.item.order === 'number' ? a.item.order : Number.POSITIVE_INFINITY;
    const ob = typeof b.item.order === 'number' ? b.item.order : Number.POSITIVE_INFINITY;
    if (oa !== ob) return oa - ob;
    const c = collator.compare(label(a), label(b));
    return c !== 0 ? c : a.item.id.localeCompare(b.item.id);
  });
}

function articleDate(r: { item: AnyEntity; served: Obj }, lang: LangOrAll): string {
  if (lang !== 'all') return typeof r.served.date === 'string' ? r.served.date : '';
  let max = '';
  for (const loc of Object.values(r.item.locales ?? {})) {
    const d = loc && typeof loc.date === 'string' ? loc.date : '';
    if (d > max) max = d;
  }
  return max;
}

function serveList<T>(
  items: readonly T[],
  lang: LangOrAll,
  opts: {
    type: EntityType;
    includeUntranslated?: boolean;
    filter?: (item: T) => boolean;
    sort?: 'default' | 'date';
  },
): { available_languages: Lang[]; items: Obj[] } {
  const all = items as unknown as AnyEntity[];
  const available = LANGS.filter((l) => all.some((i) => i.locales?.[l] != null));
  const filtered = opts.filter ? (items.filter(opts.filter) as unknown as AnyEntity[]) : all;
  const rows: { item: AnyEntity; served: Obj }[] = [];
  for (const item of filtered) {
    const apiUrl = apiUrlFor(opts.type, item.id);
    if (lang === 'all') {
      rows.push({ item, served: toAllLangs(item, apiUrl) });
    } else {
      const served = flattenEntity(item, lang, { includeUntranslated: opts.includeUntranslated, apiUrl });
      if (served) rows.push({ item, served });
    }
  }
  if (opts.sort === 'date') {
    rows.sort((a, b) => {
      const da = articleDate(a, lang);
      const db = articleDate(b, lang);
      if (da !== db) return da < db ? 1 : -1;
      return a.item.id.localeCompare(b.item.id);
    });
  } else {
    sortDefault(rows, lang);
  }
  return { available_languages: available, items: rows.map((r) => r.served) };
}

function listEnvelope<R>(
  self: string,
  lang: LangOrAll,
  served: { available_languages: Lang[]; items: unknown[] },
  extra: Obj = {},
  pagination?: Pagination,
): R {
  const env: Obj = {
    meta: buildMeta(self, lang),
    lang,
    available_languages: served.available_languages,
    count: served.items.length,
  };
  if (pagination) env.pagination = pagination;
  Object.assign(env, extra);
  env.items = served.items;
  return env as R;
}

function getItem<T, R>(
  items: readonly T[],
  id: string,
  lang: LangOrAll,
  type: EntityType,
  opts: BaseOptions,
  self: string,
): R {
  const item = (items as unknown as AnyEntity[]).find((i) => i.id === id);
  if (!item) throw new AgentError('not_found', `Unknown id '${id.slice(0, 120)}'.`);
  const available = availableLanguages(item.locales);
  const apiUrl = apiUrlFor(type, item.id);
  if (lang === 'all') {
    return { meta: buildMeta(self, lang), lang, available_languages: available, item: toAllLangs(item, apiUrl) } as R;
  }
  const served = flattenEntity(item, lang, { includeUntranslated: opts.include_untranslated, apiUrl });
  if (!served) {
    throw new AgentError(
      'not_found',
      `Item '${id}' is not available in '${lang}'. Available: ${available.join(', ')}. ` +
        `Retry with lang=${available[0] ?? DEFAULT_LANG} or include_untranslated=true.`,
    );
  }
  return { meta: buildMeta(self, lang), lang, available_languages: available, item: served } as R;
}

function collectionSelf(key: EndpointKey, lang: LangOrAll, params: ReadonlyArray<readonly [string, QueryValue]> = []) {
  return selfUrl(endpointPath(key), [['lang', lang], ...params]);
}

function itemSelf(stem: ItemEndpointStem, id: string, lang: LangOrAll, includeUntranslated?: boolean) {
  return selfUrl(new URL(itemUrl(stem, id)).pathname, [
    ['lang', lang],
    ['include_untranslated', lang !== 'all' && !!includeUntranslated],
  ]);
}

/* ------------------------------------------------------------------------------------------ */
/* Public API: company, products, solutions, industries                                       */
/* ------------------------------------------------------------------------------------------ */

/**
 * Company record. The company is a singleton, so it ALWAYS falls back along the language chain
 * (marked `untranslated: true`) instead of 404-ing when a language is missing.
 */
export function getCompany(lang: LangOrAll, _opts: BaseOptions = {}): CompanyResponse {
  const company = FILES.company.items[0];
  if (!company) throw new AgentError('not_found', 'Company record is missing from the dataset.');
  const self = collectionSelf('company', lang);
  const available = availableLanguages(company.locales);
  const item = lang === 'all' ? toAllLangs(company) : flattenEntity(company, lang, { includeUntranslated: true });
  if (!item) throw new AgentError('not_found', 'Company record has no localized content.');
  return { meta: buildMeta(self, lang), lang, available_languages: available, item } as unknown as CompanyResponse;
}

export function listProducts(lang: LangOrAll, filters: ProductFilters = {}): ProductListResponse {
  const category = assertEnum('category', filters.category, PRODUCT_CATEGORIES);
  const served = serveList(FILES.products.items, lang, {
    type: 'product',
    includeUntranslated: filters.include_untranslated,
    filter: category ? (p) => p.category === category : undefined,
  });
  const self = collectionSelf('products', lang, [
    ['category', category],
    ['include_untranslated', lang !== 'all' && !!filters.include_untranslated],
  ]);
  return listEnvelope(self, lang, served);
}

export function getProduct(id: string, lang: LangOrAll, opts: BaseOptions = {}): ProductResponse {
  return getItem(FILES.products.items, id, lang, 'product', opts, itemSelf('products', id, lang, opts.include_untranslated));
}

export function listSolutions(lang: LangOrAll, filters: BaseOptions = {}): SolutionListResponse {
  const served = serveList(FILES.solutions.items, lang, { type: 'solution', includeUntranslated: filters.include_untranslated });
  const self = collectionSelf('solutions', lang, [['include_untranslated', lang !== 'all' && !!filters.include_untranslated]]);
  return listEnvelope(self, lang, served);
}

export function listIndustries(lang: LangOrAll, filters: BaseOptions = {}): IndustryListResponse {
  const served = serveList(FILES.industries.items, lang, { type: 'industry', includeUntranslated: filters.include_untranslated });
  const self = collectionSelf('industries', lang, [['include_untranslated', lang !== 'all' && !!filters.include_untranslated]]);
  return listEnvelope(self, lang, served);
}

/* ------------------------------------------------------------------------------------------ */
/* Integrations                                                                                */
/* ------------------------------------------------------------------------------------------ */

function integrationCategories(lang: LangOrAll, includeUntranslated?: boolean): Obj[] {
  return serveList(FILES['integration-categories'].items, lang, { type: 'integration-category', includeUntranslated }).items;
}

export function listIntegrations(lang: LangOrAll, filters: IntegrationFilters = {}): IntegrationListResponse {
  const { category, product } = filters;
  const served = serveList(FILES.integrations.items, lang, {
    type: 'integration',
    includeUntranslated: filters.include_untranslated,
    filter: (i) =>
      (!category || (i.category_ids ?? []).includes(category)) && (!product || (i.product_ids ?? []).includes(product)),
  });
  const self = collectionSelf('integrations', lang, [
    ['category', category],
    ['product', product],
    ['include_untranslated', lang !== 'all' && !!filters.include_untranslated],
  ]);
  return listEnvelope(self, lang, served, {
    categories: integrationCategories(lang, filters.include_untranslated),
  });
}

export function getIntegration(id: string, lang: LangOrAll, opts: BaseOptions = {}): IntegrationResponse {
  return getItem(
    FILES.integrations.items,
    id,
    lang,
    'integration',
    opts,
    itemSelf('integrations', id, lang, opts.include_untranslated),
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Case studies, articles, FAQ, support, pages                                                 */
/* ------------------------------------------------------------------------------------------ */

export function listCaseStudies(lang: LangOrAll, filters: CaseStudyFilters = {}): CaseStudyListResponse {
  const { industry, product } = filters;
  const served = serveList(FILES['case-studies'].items, lang, {
    type: 'case-study',
    includeUntranslated: filters.include_untranslated,
    filter: (c) =>
      (!industry || (c.industry_ids ?? []).includes(industry)) && (!product || (c.product_ids ?? []).includes(product)),
  });
  const self = collectionSelf('caseStudies', lang, [
    ['industry', industry],
    ['product', product],
    ['include_untranslated', lang !== 'all' && !!filters.include_untranslated],
  ]);
  return listEnvelope(self, lang, served);
}

export function getCaseStudy(id: string, lang: LangOrAll, opts: BaseOptions = {}): CaseStudyResponse {
  return getItem(
    FILES['case-studies'].items,
    id,
    lang,
    'case-study',
    opts,
    itemSelf('case-studies', id, lang, opts.include_untranslated),
  );
}

export function listArticles(lang: LangOrAll, filters: ArticleFilters = {}): ArticleListResponse {
  const page = resolvePage(filters, LIMITS.articles);
  const { topic } = filters;
  const served = serveList(FILES.articles.items, lang, {
    type: 'article',
    includeUntranslated: filters.include_untranslated,
    filter: topic ? (a) => (a.topics ?? []).includes(topic) : undefined,
    sort: 'date',
  });
  const urlFor = (offset: number) =>
    collectionSelf('articles', lang, [
      ['topic', topic],
      ['include_untranslated', lang !== 'all' && !!filters.include_untranslated],
      ['limit', page.limit],
      ['offset', offset || undefined],
    ]);
  const p = paginate(served.items, page, urlFor);
  return listEnvelope(urlFor(page.offset), lang, { available_languages: served.available_languages, items: p.items }, {}, p.pagination);
}

export function getFaq(lang: LangOrAll, filters: FaqFilters = {}): FaqListResponse {
  const { topic } = filters;
  const served = serveList(FILES.faq.items, lang, {
    type: 'faq',
    includeUntranslated: filters.include_untranslated,
    filter: topic ? (f) => f.topic === topic : undefined,
  });
  const self = collectionSelf('faq', lang, [
    ['topic', topic],
    ['include_untranslated', lang !== 'all' && !!filters.include_untranslated],
  ]);
  return listEnvelope(self, lang, served);
}

export function getSupport(lang: LangOrAll, filters: SupportFilters = {}): SupportListResponse {
  const kind = assertEnum('kind', filters.kind, SUPPORT_KINDS);
  const served = serveList(FILES.support.items, lang, {
    type: 'support',
    includeUntranslated: filters.include_untranslated,
    filter: kind ? (s) => s.kind === kind : undefined,
  });
  const self = collectionSelf('support', lang, [
    ['kind', kind],
    ['include_untranslated', lang !== 'all' && !!filters.include_untranslated],
  ]);
  return listEnvelope(self, lang, served);
}

/** Page index (not localized; one row per URL). Excluded rows hidden unless include_excluded. */
export function listPages(lang: LangOrAll, filters: PageFilters = {}): PageListResponse {
  const type = assertEnum('type', filters.type, PAGE_TYPES);
  const page = resolvePage(filters, LIMITS.pages);
  const rows = FILES.pages.items;
  const available = LANGS.filter((l) => rows.some((r) => r.lang === l));
  const order = new Map<string, number>(LANGS.map((l, i) => [l, i]));
  const filtered = rows
    .filter(
      (r) =>
        (lang === 'all' || r.lang === lang) &&
        (filters.include_excluded || !r.excluded) &&
        (!type || r.type === type),
    )
    .slice()
    .sort((a, b) => (order.get(a.lang) ?? 99) - (order.get(b.lang) ?? 99) || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
  const urlFor = (offset: number) =>
    collectionSelf('pages', lang, [
      ['type', type],
      ['include_excluded', !!filters.include_excluded],
      ['limit', page.limit],
      ['offset', offset || undefined],
    ]);
  const p = paginate(filtered, page, urlFor);
  return listEnvelope(urlFor(page.offset), lang, { available_languages: available, items: p.items }, {}, p.pagination);
}

/* ------------------------------------------------------------------------------------------ */
/* Search                                                                                      */
/* ------------------------------------------------------------------------------------------ */

interface SearchDoc {
  hit: Omit<SearchHit, 'score'>;
  title: string;
  summary: string;
  body: string;
}

/** Lower-case, strip diacritics (å→a, ö→o, ø→o, æ→ae, ß→ss), non-alphanumerics -> space. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function bodyText(o: Obj): string {
  const parts: string[] = [str(o.description), str(o.tagline), str(o.a)];
  for (const f of Array.isArray(o.features) ? o.features : []) {
    if (isPlainObject(f)) parts.push(str(f.name), str(f.description));
  }
  for (const b of Array.isArray(o.benefits) ? o.benefits : []) parts.push(str(b));
  for (const q of Array.isArray(o.quick_answer) ? o.quick_answer : []) parts.push(str(q));
  if (isPlainObject(o.customer)) parts.push(str(o.customer.name));
  return parts.filter(Boolean).join(' ');
}

/** Entity types `searchSite` can return: every type except 'page' (pages are listed by listPages, not searched). */
export type SearchType = Exclude<EntityType, 'page'>;

const SEARCH_SOURCES: ReadonlyArray<{ type: SearchType; items: () => readonly unknown[] }> = [
  { type: 'company', items: () => FILES.company.items },
  { type: 'product', items: () => FILES.products.items },
  { type: 'solution', items: () => FILES.solutions.items },
  { type: 'industry', items: () => FILES.industries.items },
  { type: 'integration-category', items: () => FILES['integration-categories'].items },
  { type: 'integration', items: () => FILES.integrations.items },
  { type: 'case-study', items: () => FILES['case-studies'].items },
  { type: 'article', items: () => FILES.articles.items },
  { type: 'faq', items: () => FILES.faq.items },
  { type: 'support', items: () => FILES.support.items },
];

function toDoc(type: EntityType, o: Obj, lang: Lang): SearchDoc {
  const id = str(o.id);
  const title = nameOf(o);
  const rawSummary = str(o.summary) || str(o.a) || str(o.description) || str(o.tagline);
  const summary = rawSummary.length > 300 ? `${rawSummary.slice(0, 297).trimEnd()}…` : rawSummary;
  const url =
    type === 'company'
      ? HOME_URLS[lang]
      : str(o.url) || str(o.source_url) || `${AGENT_PAGE_URLS[lang]}#${id}`;
  const hit: Omit<SearchHit, 'score'> = { id, type, lang: (o.lang as Lang) ?? lang, title, url };
  if (summary) hit.summary = summary;
  const api = apiUrlFor(type, id);
  if (api) hit.api_url = api;
  return {
    hit,
    title: normalizeText(title),
    summary: normalizeText(rawSummary),
    body: normalizeText(bodyText(o)),
  };
}

const docCache = new Map<string, SearchDoc[]>();

function searchDocs(lang: LangOrAll, includeUntranslated: boolean): SearchDoc[] {
  const key = `${lang}|${lang === 'all' ? 0 : includeUntranslated ? 1 : 0}`;
  const cached = docCache.get(key);
  if (cached) return cached;
  const docs: SearchDoc[] = [];
  for (const src of SEARCH_SOURCES) {
    for (const raw of src.items()) {
      const item = raw as AnyEntity;
      const langs: Lang[] = lang === 'all' ? availableLanguages(item.locales) : [lang];
      for (const l of langs) {
        const flat = flattenEntity(item, l, {
          includeUntranslated: lang === 'all' ? false : includeUntranslated || src.type === 'company',
        });
        if (flat) docs.push(toDoc(src.type, flat, l));
      }
    }
  }
  docCache.set(key, docs);
  return docs;
}

function scoreDoc(doc: SearchDoc, tokens: string[], phrase: string): number {
  if (tokens.length === 0) return 0;
  let sum = 0;
  for (const t of tokens) {
    if (doc.title.includes(t)) sum += 1;
    else if (doc.summary.includes(t)) sum += 0.6;
    else if (doc.body.includes(t)) sum += 0.3;
  }
  if (sum === 0) return 0;
  let score = (sum / tokens.length) * 0.8;
  if (phrase && doc.title.includes(phrase)) score += 0.2;
  else if (phrase && (doc.summary.includes(phrase) || doc.body.includes(phrase))) score += 0.1;
  return Math.round(Math.min(1, score) * 1000) / 1000;
}

/** Allowed values of the search `type` filter (REST `type`, MCP `type`): ENTITY_TYPES without 'page'. */
export const SEARCH_TYPES: readonly SearchType[] = SEARCH_SOURCES.map((s) => s.type);

const TYPE_RANK = new Map<string, number>(ENTITY_TYPES.map((t, i) => [t, i]));

/**
 * Full-text search over every collection except pages (data-model §4.F).
 * `q` 2–200 chars (400 invalid_parameter otherwise). `lang=all` returns one hit per (id, language).
 */
export function searchSite(
  q: string,
  lang: LangOrAll,
  limit?: number,
  opts: SearchOptions = {},
): SearchResponse {
  const query = (q ?? '').trim();
  if (query.length < LIMITS.search.minQueryLength || query.length > LIMITS.search.maxQueryLength) {
    throw new AgentError(
      'invalid_parameter',
      `Search query must be ${LIMITS.search.minQueryLength}–${LIMITS.search.maxQueryLength} characters.`,
    );
  }
  const typeList =
    typeof opts.type === 'string'
      ? opts.type.split(',').map((s) => s.trim()).filter(Boolean)
      : (opts.type ?? []).map((s) => s.trim()).filter(Boolean);
  // 'page' is rejected (400 invalid_parameter) like any unknown type: pages are not searchable (use pages.json).
  const types = typeList.map((t) => assertEnum('type', t, SEARCH_TYPES) as EntityType);
  const page = resolvePage({ limit, offset: opts.offset }, LIMITS.search);
  const includeUntranslated = !!opts.include_untranslated;

  const phrase = normalizeText(query);
  const tokens = [...new Set(phrase.split(' ').filter((t) => t.length >= 2))];
  if (tokens.length === 0 && phrase) tokens.push(phrase);

  const docs = searchDocs(lang, includeUntranslated);
  const available = LANGS.filter((l) =>
    SEARCH_SOURCES.some((s) => s.items().some((i) => (i as AnyEntity).locales?.[l] != null)),
  );
  const hits: SearchHit[] = [];
  for (const d of docs) {
    if (types.length && !types.includes(d.hit.type)) continue;
    const score = scoreDoc(d, tokens, phrase);
    if (score > 0) hits.push({ ...d.hit, score });
  }
  hits.sort(
    (a, b) =>
      b.score - a.score ||
      (TYPE_RANK.get(a.type) ?? 99) - (TYPE_RANK.get(b.type) ?? 99) ||
      a.id.localeCompare(b.id) ||
      LANGS.indexOf(a.lang) - LANGS.indexOf(b.lang),
  );
  const urlFor = (offset: number) =>
    selfUrl(endpointPath('search'), [
      ['q', query],
      ['lang', lang],
      ['type', types.length ? types : undefined],
      ['include_untranslated', lang !== 'all' && includeUntranslated],
      ['limit', page.limit],
      ['offset', offset || undefined],
    ]);
  const p = paginate(hits, page, urlFor);
  const env = listEnvelope<ListResponse<SearchHit>>(
    urlFor(page.offset),
    lang,
    { available_languages: available, items: p.items },
    { query },
    p.pagination,
  );
  return env as SearchResponse;
}

/* Re-exported for consumers that only need the item envelope type. */
export type { ItemResponse };
