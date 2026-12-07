/**
 * Data model + API contract types for the Caspeco agent layer. Types only (no runtime code).
 *
 * Two shapes exist for every localized entity:
 *  - Stored (agent-data/*.json): language-neutral fields + `locales: { sv: {...}, en: {...}, ... }`.
 *  - Served (REST / MCP / agent page): `Flat<T>` for a single language, `AllLangs<T>` for `lang=all`.
 * The flattening rules are specified in research/data-model.md.
 */

import type { Lang, LangOrAll } from './i18n';
import type { ErrorCode } from './config';

export type { Lang, LangOrAll, ErrorCode };

/* ------------------------------------------------------------------------------------------ */
/* Primitives                                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** Absolute https URL (canonical: no trailing slash, no `/sv/` prefix). */
export type Url = string;
/** `YYYY-MM-DD` */
export type IsoDate = string;
/** RFC 3339 / ISO 8601 date-time, UTC (`2026-12-02T10:00:00Z`). */
export type IsoDateTime = string;
/** Kebab-case, language-neutral, stable id (see ID_PREFIX in config.ts). */
export type Id = string;

/** Per-language values. A missing key means "not available in that language". */
export type Localized<T> = Partial<Record<Lang, T>>;

/** Markets Caspeco sells in (also the DemoRequest country enum, plus 'other'). */
export type MarketCode = 'SE' | 'NO' | 'FR' | 'BE' | 'NL';
/** ISO 3166-1 alpha-2. */
export type CountryCode = MarketCode | (string & {});

export type EntityType =
  | 'company'
  | 'product'
  | 'solution'
  | 'industry'
  | 'integration-category'
  | 'integration'
  | 'case-study'
  | 'article'
  | 'faq'
  | 'support'
  | 'page';

/* ------------------------------------------------------------------------------------------ */
/* Data files                                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** `meta` block at the top of every agent-data/*.json file. */
export interface DataFileMeta {
  /** Dataset version (DATASET.version in config.ts). */
  version: string;
  generated_at: IsoDateTime;
  /** Pages / sitemaps this file was built from. */
  sources: Url[];
}

/** Top-level shape of every agent-data/*.json file (company.json holds exactly one item). */
export interface DataFile<T> {
  meta: DataFileMeta;
  items: T[];
}

/** Fields shared by every top-level localized entity. */
export interface EntityBase<L> {
  id: Id;
  /** Sort key (ascending); ties broken by localized name/title. */
  order?: number;
  locales: Localized<L>;
  /** Pages that support the facts in this record. Never empty. */
  sources: Url[];
}

/** Cross-references by id. */
export interface RelatedIds {
  product_ids?: Id[];
  solution_ids?: Id[];
  industry_ids?: Id[];
  integration_ids?: Id[];
  case_study_ids?: Id[];
  article_ids?: Id[];
}

/* ------------------------------------------------------------------------------------------ */
/* Company                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export interface PostalAddress {
  street?: string;
  postal_code?: string;
  city: string;
  region?: string;
  country: CountryCode;
}

export interface Office {
  id: Id; // office-{city}
  kind: 'headquarters' | 'office';
  name?: string;
  address: PostalAddress;
  phone?: string;
  email?: string;
  source: Url;
}

export interface Market {
  country: MarketCode;
  /** Site languages serving this market. */
  languages: Lang[];
  since?: number;
  source?: Url;
}

export type ContactPurpose =
  | 'sales'
  | 'support'
  | 'general'
  | 'billing'
  | 'press'
  | 'careers'
  | 'partners'
  /** Data protection / GDPR enquiries (e.g. the DPO address). */
  | 'privacy';

export interface ContactChannel {
  id: Id; // contact-{market}-{purpose}-{kind}
  market: MarketCode | 'global';
  purpose: ContactPurpose;
  kind: 'email' | 'phone' | 'form' | 'web' | 'chat';
  /** Email address, phone number as published (e.g. '+46 18 10 00 18'), or URL. */
  value: string;
  locales?: Localized<{ label: string; hours?: string }>;
  source: Url;
}

export interface SocialProfile {
  platform: 'linkedin' | 'facebook' | 'instagram' | 'youtube' | 'x' | 'tiktok' | 'other';
  url: Url;
  market?: MarketCode | 'global';
}

/** One verifiable claim. Numbers only when published on `source`. */
export interface Fact {
  id: Id; // fact-{slug}
  value?: string | number;
  unit?: string;
  as_of?: IsoDate;
  locales: Localized<{ statement: string }>;
  source: Url;
}

/** Only people already named on the public site. */
export interface Person {
  id: Id; // person-{firstname-lastname}
  name: string;
  linkedin?: Url;
  /** Why this person is listed, e.g. 'Media contact (newsroom)'. */
  role_note?: string;
  locales: Localized<{ title: string }>;
  source: Url;
}

export interface CompanyLocale {
  tagline?: string;
  description: string;
  /** 3–6 bullet answers for "who is Caspeco?" */
  quick_answer: string[];
  /** e.g. "Pricing is quote-based; contact sales." */
  pricing_policy: { summary: string; url?: Url };
  contact_url: Url;
  careers_url?: Url;
  about_url?: Url;
}

export interface Company extends EntityBase<CompanyLocale> {
  /** Always COMPANY_ID ('caspeco'). */
  id: Id;
  name: string;
  legal_name?: string;
  org_number?: string;
  url: Url;
  logo?: Url;
  founded?: { year: number; source: Url };
  hq: PostalAddress & { source?: Url };
  markets: Market[];
  offices: Office[];
  contact_channels: ContactChannel[];
  socials: SocialProfile[];
  facts: Fact[];
  leadership?: Person[];
}

/* ------------------------------------------------------------------------------------------ */
/* Products, solutions, industries                                                             */
/* ------------------------------------------------------------------------------------------ */

export type ProductCategory = 'pos' | 'booking' | 'staff' | 'analytics' | 'ai' | 'hardware' | 'other';

export interface Feature {
  name: string;
  description: string;
}

export interface ProductLocale {
  name: string;
  summary: string;
  description?: string;
  features: Feature[];
  url: Url;
}

export interface Product extends EntityBase<ProductLocale> {
  category: ProductCategory;
  /** Parent product for modules/add-ons (e.g. a kiosk under POS). */
  parent_id?: Id;
  related?: RelatedIds;
}

export interface SolutionLocale {
  name: string;
  summary: string;
  description?: string;
  benefits?: string[];
  url: Url;
}

export interface Solution extends EntityBase<SolutionLocale> {
  product_ids: Id[];
  industry_ids?: Id[];
  related?: RelatedIds;
}

export interface IndustryLocale {
  name: string;
  summary: string;
  description?: string;
  url: Url;
}

export interface Industry extends EntityBase<IndustryLocale> {
  product_ids: Id[];
  solution_ids?: Id[];
  case_study_ids?: Id[];
}

/* ------------------------------------------------------------------------------------------ */
/* Integrations                                                                                */
/* ------------------------------------------------------------------------------------------ */

export interface IntegrationCategoryLocale {
  name: string;
  summary?: string;
  url?: Url;
}

export type IntegrationCategory = EntityBase<IntegrationCategoryLocale>;

export interface IntegrationLocale {
  name: string;
  summary: string;
  url: Url;
}

export interface Integration extends EntityBase<IntegrationLocale> {
  category_ids: Id[];
  product_ids: Id[];
  partner_website?: Url;
}

/* ------------------------------------------------------------------------------------------ */
/* Case studies, articles, FAQ, support                                                        */
/* ------------------------------------------------------------------------------------------ */

export interface CaseResult {
  metric: string;
  /** As published, e.g. "30 %", "2 hours/week". Never computed or rounded. */
  value: string;
  context?: string;
}

export interface Quote {
  text: string;
  author?: string;
  role?: string;
}

export interface CaseStudyLocale {
  title: string;
  summary: string;
  results: CaseResult[];
  quote?: Quote;
  url: Url;
}

export interface CaseStudy extends EntityBase<CaseStudyLocale> {
  customer: {
    name: string;
    website?: Url;
    country?: CountryCode;
    city?: string;
  };
  industry_ids: Id[];
  product_ids: Id[];
  published?: IsoDate;
}

export interface ArticleLocale {
  title: string;
  summary: string;
  url: Url;
  date: IsoDate;
  /** 'published' when the page states a date; 'lastmod' when taken from sitemap.xml. */
  date_kind: 'published' | 'lastmod';
}

export interface Article extends EntityBase<ArticleLocale> {
  topics?: string[];
  product_ids?: Id[];
}

export interface FaqLocale {
  q: string;
  /** Plain text, entities decoded. */
  a: string;
  source_url: Url;
}

export interface FaqItem extends EntityBase<FaqLocale> {
  /** Kebab-case topic key, e.g. 'pos', 'booking', 'pricing', 'general'. */
  topic: string;
  product_ids?: Id[];
}

export type SupportKind =
  | 'support'
  | 'help-center'
  | 'login'
  | 'developer-portal'
  | 'api-docs'
  | 'documents'
  | 'status'
  | 'other';

export interface SupportLocale {
  name: string;
  description: string;
  url: Url;
}

export interface SupportResource extends EntityBase<SupportLocale> {
  kind: SupportKind;
  audience?: 'customer' | 'developer' | 'prospect';
}

/* ------------------------------------------------------------------------------------------ */
/* Page index (not localized: one entry per URL)                                               */
/* ------------------------------------------------------------------------------------------ */

export type PageType =
  | 'home'
  | 'product'
  | 'solution'
  | 'industry'
  | 'integration'
  | 'integration-category'
  | 'case-study'
  | 'article'
  | 'listing'
  | 'support'
  | 'contact'
  | 'about'
  | 'careers'
  | 'legal'
  | 'agent'
  | 'campaign'
  | 'thank-you'
  /** Marketing / SEO landing page (e.g. /casper, /kassasystem-restaurang). */
  | 'landing'
  /** Feature-list page of a product (e.g. /analys-funktioner). */
  | 'feature'
  | 'other';

export interface PageEntry {
  url: Url;
  lang: Lang;
  type: PageType;
  title: string;
  /** Shared by all translations of the same page: entity id if the page is an entity's page, else `page-{slug}`. */
  group_id: Id;
  /** Entity this page is the canonical page of, if any. */
  entity_id?: Id;
  lastmod?: IsoDate;
  /** Excluded from agent data (duplicates `-2-2`, campaigns, thank-you pages). Listed only with include_excluded. */
  excluded?: boolean;
  excluded_reason?: 'duplicate' | 'campaign' | 'thank-you' | 'other';
  /** Set by tools/refresh-agent-data.mjs when the URL left the sitemap. */
  removed?: boolean;
  /** Date the URL was first seen missing from the sitemap. */
  removed_on?: IsoDate;
}

/* ------------------------------------------------------------------------------------------ */
/* Flattening (served shapes)                                                                  */
/* ------------------------------------------------------------------------------------------ */

type Simplify<T> = { [K in keyof T]: T[K] } & {};

/** Added to every top-level item served in one language. */
export interface FlatFields {
  /** Language of THIS item's content (differs from the request lang only for fallbacks). */
  lang: Lang;
  available_languages: Lang[];
  /** Language -> canonical page URL (from locales[l].url, or source_url for FAQ). */
  alternates: Partial<Record<Lang, Url>>;
  /** Item endpoint, when one exists (products, integrations, case studies). */
  api_url?: Url;
  /** Present (true) only when served from a fallback language (`include_untranslated=true`). */
  untranslated?: true;
}

/** Added to nested localized objects (facts, people, contact labels) after flattening. */
export interface NestedFlatFields {
  untranslated?: true;
}

/** `Localized<X> | undefined` -> X */
type LocaleValue<LS> = NonNullable<NonNullable<LS>[keyof NonNullable<LS>]>;

type FlattenDeep<T, Top extends boolean> = T extends readonly (infer U)[]
  ? FlattenDeep<U, false>[]
  : T extends object
    ? 'locales' extends keyof T
      ? Simplify<
          { [K in keyof T as K extends 'locales' ? never : K]: FlattenDeep<T[K], false> } & FlattenDeep<
            LocaleValue<T['locales']>,
            false
          > &
            (Top extends true ? FlatFields : NestedFlatFields)
        >
      : { [K in keyof T]: FlattenDeep<T[K], false> }
    : T;

/** Entity served for one language: `locales[lang]` merged into the root, nested locales flattened too. */
export type Flat<T> = FlattenDeep<T, true>;

/** Entity served with `lang=all`: stored shape (with `locales`) plus discovery fields. */
export type AllLangs<T> = T & Pick<FlatFields, 'available_languages' | 'alternates' | 'api_url'>;

/** Either served shape. */
export type Served<T> = Flat<T> | AllLangs<T>;

export type CompanyView = Flat<Company>;
export type ProductView = Flat<Product>;
export type SolutionView = Flat<Solution>;
export type IndustryView = Flat<Industry>;
export type IntegrationCategoryView = Flat<IntegrationCategory>;
export type IntegrationView = Flat<Integration>;
export type CaseStudyView = Flat<CaseStudy>;
export type ArticleView = Flat<Article>;
export type FaqView = Flat<FaqItem>;
export type SupportView = Flat<SupportResource>;

/* ------------------------------------------------------------------------------------------ */
/* API envelopes                                                                               */
/* ------------------------------------------------------------------------------------------ */

/** `meta` block of every JSON API response. */
export interface Meta {
  api_version: string;
  dataset_version: string;
  /** DATASET.dateModified */
  date_modified: IsoDate;
  /** Time the response was generated. */
  generated_at: IsoDateTime;
  /** Canonical URL of this response (incl. query). */
  self: Url;
  openapi: Url;
  /** Agent page in the response language (sv page for lang=all). */
  agent_page: Url;
  /** Usage terms for AI systems. */
  terms: Url; // ai.txt
}

export interface Pagination {
  total: number;
  limit: number;
  offset: number;
  /** URL of the next page, or null. */
  next: Url | null;
}

export interface ListResponse<T> {
  meta: Meta;
  lang: LangOrAll;
  /** Languages in which this collection has at least one item. */
  available_languages: Lang[];
  /** Number of items in THIS response. */
  count: number;
  /** Only on paginated endpoints (articles, pages, search). */
  pagination?: Pagination;
  items: T[];
}

export interface ItemResponse<T> {
  meta: Meta;
  lang: LangOrAll;
  /** Languages this item exists in. */
  available_languages: Lang[];
  item: T;
}

export type CompanyResponse = ItemResponse<Served<Company>>;
export type ProductListResponse = ListResponse<Served<Product>>;
export type ProductResponse = ItemResponse<Served<Product>>;
export type SolutionListResponse = ListResponse<Served<Solution>>;
export type IndustryListResponse = ListResponse<Served<Industry>>;
export type IntegrationListResponse = ListResponse<Served<Integration>> & {
  /** All integration categories in the same language mode (filter values for `?category=`). */
  categories: Served<IntegrationCategory>[];
};
export type IntegrationResponse = ItemResponse<Served<Integration>>;
export type CaseStudyListResponse = ListResponse<Served<CaseStudy>>;
export type CaseStudyResponse = ItemResponse<Served<CaseStudy>>;
export type ArticleListResponse = ListResponse<Served<Article>>;
export type FaqListResponse = ListResponse<Served<FaqItem>>;
export type SupportListResponse = ListResponse<Served<SupportResource>>;
export type PageListResponse = ListResponse<PageEntry>;

export interface SearchHit {
  id: Id;
  type: EntityType;
  lang: Lang;
  title: string;
  summary?: string;
  url: Url;
  api_url?: Url;
  /** Relevance, higher is better (0–1). */
  score: number;
}

export type SearchResponse = ListResponse<SearchHit> & { query: string };

export interface EndpointInfo {
  name: string;
  method: 'GET' | 'POST';
  url: Url;
  description: string;
  params?: string[];
  mcp_tool?: string;
}

export interface IndexResponse {
  meta: Meta;
  name: string;
  description: string;
  languages: { code: Lang; bcp47: string; name: string; agent_page: Url }[];
  endpoints: EndpointInfo[];
  mcp: { url: Url; transport: 'streamable-http'; tools: string[] };
  discovery: {
    llms_txt: Url;
    llms_full_txt: Url;
    ai_txt: Url;
    openapi: Url;
    api_catalog: Url;
    well_known_api_catalog: Url;
    sitemap: Url;
  };
}

export interface ValidationIssue {
  /** Dot path, e.g. 'person.email'. */
  path: string;
  message: string;
}

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    details?: ValidationIssue[];
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Demo request (POST /agent/v1/demo-request.json, MCP submit_demo_request)                   */
/* Keep in sync with DemoRequestSchema in schemas.ts (a compile-time check lives there).      */
/* ------------------------------------------------------------------------------------------ */

export type DemoCountry = MarketCode | 'other';

export interface DemoRequest {
  person: {
    name: string;
    email: string;
    phone?: string;
    role?: string;
  };
  company: {
    name: string;
    country: DemoCountry;
    /** Industry id (e.g. 'industry-restaurants') or free text. */
    industry?: string;
    /** Number of venues/units. */
    venues?: number;
    website?: string;
  };
  interest: {
    /** Product ids (e.g. 'product-pos') or free-text product names. */
    products?: string[];
    message?: string;
    /** Defaults from company.country when omitted (SE→sv, NO→no, FR→fr, BE→frbg, NL→nl, other→en). */
    preferred_language?: Lang;
  };
  agent_context: {
    /** Must be literally `true`: the human user explicitly asked the agent to submit. */
    user_authorized_submission: true;
    agent_name?: string;
    consent_statement?: string;
  };
  /** Honeypot (undocumented). A non-empty value gets a silent fake 202 and is not forwarded. */
  website_url_confirm?: string;
}

/**
 * Body of the HMAC-signed forward from Next.js to the WordPress plugin (caspeco-agent-leads).
 * Headers: `X-Caspeco-Timestamp: <unix seconds>`, `X-Caspeco-Signature: sha256=<hex HMAC-SHA256(secret, timestamp + "." + rawBody)>`.
 */
export interface LeadForwardPayload {
  lead_id: string;
  received_at: IsoDateTime;
  channel: 'rest' | 'mcp';
  /** Resolved (never empty) follow-up language. */
  preferred_language: Lang;
  request: Omit<DemoRequest, 'website_url_confirm'>;
  user_agent?: string;
  /** Client IP as seen by Next.js, inside the signed body (WP throttles on it). */
  client_ip?: string;
}

export interface DemoRequestResponse {
  status: 'received';
  /** `caspeco-lead-YYYY-XXXXXXXX` */
  lead_id: string;
  received_at: IsoDateTime;
  message: string;
  next_step: string;
}
