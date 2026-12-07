/**
 * Language model for the Caspeco agent layer (agent pages, /agent/v1 JSON API, MCP, llms.txt).
 *
 * - Six site languages. `sv` is the default and lives at the site root (no prefix).
 * - `Lang` codes are the site's own path codes (`frbg` = Belgian French), NOT BCP 47.
 *   Use `BCP47[lang]` for `<html lang>`, `hreflang`, `Content-Language` and JSON-LD `inLanguage`.
 * - No runtime dependencies; safe to import from server components, route handlers and MCP tools.
 */

export const LANGS = ['sv', 'en', 'no', 'fr', 'frbg', 'nl'] as const;
export type Lang = (typeof LANGS)[number];
export type LangOrAll = Lang | 'all';

export const DEFAULT_LANG: Lang = 'sv';
/** hreflang="x-default" points at the default (Swedish, root) version. */
export const X_DEFAULT_LANG: Lang = DEFAULT_LANG;

/** BCP 47 tags for hreflang / html lang / Content-Language / inLanguage. */
export const BCP47: Record<Lang, string> = {
  sv: 'sv-SE',
  en: 'en',
  no: 'nb-NO',
  fr: 'fr-FR',
  frbg: 'fr-BE',
  nl: 'nl',
};

/** Native display names (used in language switchers and "Available languages" lists). */
export const LANG_NAMES: Record<Lang, string> = {
  sv: 'Svenska',
  en: 'English',
  no: 'Norsk (bokmål)',
  fr: 'Français',
  frbg: 'Français (Belgique)',
  nl: 'Nederlands',
};

/** URL path prefix per language. Swedish is served from the root. */
export const LANG_PATH_PREFIX: Record<Lang, string> = {
  sv: '',
  en: '/en',
  no: '/no',
  fr: '/fr',
  frbg: '/frbg',
  nl: '/nl',
};

/**
 * Fallback chain used ONLY when `include_untranslated=true` (top-level items) or for
 * nested localized values (always). First hit wins; the requested lang is tried first.
 */
export const LANG_FALLBACKS: Record<Lang, readonly Lang[]> = {
  sv: ['en'],
  en: ['sv'],
  no: ['en', 'sv'],
  fr: ['frbg', 'en', 'sv'],
  frbg: ['fr', 'en', 'sv'],
  nl: ['en', 'sv'],
};

/** Requested lang followed by its fallbacks, then any remaining language (stable order). */
export function fallbackChain(lang: Lang): Lang[] {
  const chain: Lang[] = [lang, ...LANG_FALLBACKS[lang]];
  for (const l of LANGS) if (!chain.includes(l)) chain.push(l);
  return chain;
}

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

/** Lenient aliases accepted by `parseLang` (lower-case keys). Canonical codes map to themselves. */
const LANG_ALIASES: Record<string, Lang> = {
  sv: 'sv', 'sv-se': 'sv',
  en: 'en', 'en-gb': 'en', 'en-us': 'en',
  no: 'no', nb: 'no', 'nb-no': 'no', 'no-no': 'no',
  fr: 'fr', 'fr-fr': 'fr',
  frbg: 'frbg', 'fr-be': 'frbg',
  nl: 'nl', 'nl-nl': 'nl', 'nl-be': 'nl',
};

/**
 * Parse a `lang` query/tool parameter.
 * - missing / empty           -> DEFAULT_LANG ('sv')
 * - 'all'                     -> 'all'
 * - canonical code or alias   -> Lang (case-insensitive; 'nb-NO' -> 'no', 'fr-BE' -> 'frbg')
 * - anything else             -> null  (caller answers 400 `invalid_lang`), including Object.prototype
 *                                names such as 'constructor' or '__proto__'
 * Arrays (repeated query params) use the first value.
 */
export function parseLang(input: string | readonly string[] | null | undefined): LangOrAll | null {
  const raw = Array.isArray(input) ? input[0] : (input as string | null | undefined);
  if (raw == null) return DEFAULT_LANG;
  const v = raw.trim().toLowerCase().replace(/_/g, '-');
  if (v === '') return DEFAULT_LANG;
  if (v === 'all') return 'all';
  // Own properties only (V-02): a plain object lookup would return Object.prototype members for
  // 'constructor', '__proto__', 'toString' and so on instead of null.
  return Object.prototype.hasOwnProperty.call(LANG_ALIASES, v) ? LANG_ALIASES[v] : null;
}

/** '/agent' + 'en' -> '/en/agent'; '/' + 'sv' -> '/'; '/' + 'en' -> '/en'. */
export function localizePath(lang: Lang, path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  const prefix = LANG_PATH_PREFIX[lang];
  if (p === '/') return prefix || '/';
  return `${prefix}${p}`;
}

/** Split a site pathname into language + language-less path. '/en/agent' -> { lang:'en', path:'/agent' }. */
export function splitLangPath(pathname: string): { lang: Lang; path: string } {
  const m = /^\/(en|no|fr|frbg|nl)(?=\/|$)(.*)$/.exec(pathname);
  if (m) return { lang: m[1] as Lang, path: m[2] || '/' };
  // Next.js internally rewrites Swedish to /sv/...; treat that as Swedish too.
  const sv = /^\/sv(?=\/|$)(.*)$/.exec(pathname);
  if (sv) return { lang: 'sv', path: sv[1] || '/' };
  return { lang: DEFAULT_LANG, path: pathname || '/' };
}

/* ------------------------------------------------------------------------------------------ */
/* Agent page UI strings                                                                       */
/* ------------------------------------------------------------------------------------------ */

/**
 * Section order + anchor ids of the agent page. Ids are language-neutral (same on all 6 pages).
 * Order (review R-06): contact and FAQ come right after the overview, before the long lists, so LLM fetchers
 * that truncate long pages still see them. The page index is only a pointer to /agent/v1/pages.json.
 */
export const AGENT_PAGE_SECTIONS = [
  { id: 'metadata', key: 'metadata' },
  { id: 'llm-discovery', key: 'discovery' },
  { id: 'agent-instructions', key: 'agent_instructions' },
  { id: 'quick-answer', key: 'quick_answer' },
  { id: 'site-index', key: 'site_index' },
  { id: 'primary-contact', key: 'primary_contact' },
  { id: 'overview', key: 'overview' },
  { id: 'contact', key: 'contact' },
  { id: 'faq', key: 'faq' },
  { id: 'products', key: 'products' },
  { id: 'solutions', key: 'solutions' },
  { id: 'industries', key: 'industries' },
  { id: 'support', key: 'support' },
  { id: 'case-studies', key: 'case_studies' },
  { id: 'integrations', key: 'integrations' },
  { id: 'articles', key: 'articles' },
  { id: 'page-index', key: 'page_index' },
] as const;

export type SectionKey = (typeof AGENT_PAGE_SECTIONS)[number]['key'];
export type AgentSection = (typeof AGENT_PAGE_SECTIONS)[number];

/** Section entry by key (use this, not an array index: the order above may change). */
export function agentSection<K extends SectionKey>(key: K): Extract<AgentSection, { key: K }> {
  const sec = AGENT_PAGE_SECTIONS.find((x) => x.key === key);
  if (!sec) throw new Error(`Unknown agent page section '${key}'`);
  return sec as Extract<AgentSection, { key: K }>;
}

export type LabelKey =
  | 'page_title'
  | 'page_description'
  | 'intro'
  | 'source'
  | 'sources'
  | 'last_updated'
  | 'available_languages'
  | 'language'
  | 'other_languages'
  | 'view_page'
  | 'features'
  | 'results'
  | 'customer'
  | 'category'
  | 'published'
  | 'updated'
  | 'partner_website'
  | 'quote'
  | 'email'
  | 'phone'
  | 'address'
  | 'json_endpoint'
  | 'not_translated';

export interface UiStrings {
  sections: Record<SectionKey, string>;
  labels: Record<LabelKey, string>;
}

const fr: UiStrings = {
  sections: {
    metadata: 'Métadonnées',
    discovery: 'Ressources lisibles par machine',
    agent_instructions: 'Instructions pour les agents IA',
    quick_answer: 'Réponse rapide',
    site_index: 'Sommaire',
    primary_contact: 'Contact principal',
    overview: 'Présentation',
    products: 'Produits',
    solutions: 'Solutions',
    industries: 'Secteurs',
    integrations: 'Intégrations',
    case_studies: 'Études de cas',
    articles: 'Articles',
    support: 'Assistance et développeurs',
    contact: 'Contact',
    faq: 'Questions fréquentes',
    page_index: 'Index des pages',
  },
  labels: {
    page_title: 'Caspeco – aperçu lisible par machine pour les agents IA',
    page_description:
      'Résumé structuré de Caspeco : produits, solutions, secteurs, intégrations, études de cas, articles, assistance et coordonnées – pour les agents IA et les modèles de langage.',
    intro:
      'Cette page est un résumé lisible par machine de caspeco.com destiné aux agents IA et aux modèles de langage. Les données proviennent de la même source que nos API JSON et notre serveur MCP.',
    source: 'Source',
    sources: 'Sources',
    last_updated: 'Dernière mise à jour',
    available_languages: 'Langues disponibles',
    language: 'Langue',
    other_languages: 'Autres versions linguistiques',
    view_page: 'Voir la page',
    features: 'Fonctionnalités',
    results: 'Résultats',
    customer: 'Client',
    category: 'Catégorie',
    published: 'Publié',
    updated: 'Mis à jour',
    partner_website: 'Site web du partenaire',
    quote: 'Citation',
    email: 'E-mail',
    phone: 'Téléphone',
    address: 'Adresse',
    json_endpoint: 'Point de terminaison JSON',
    not_translated: 'Non disponible dans cette langue',
  },
};

export const UI: Record<Lang, UiStrings> = {
  sv: {
    sections: {
      metadata: 'Metadata',
      discovery: 'Maskinläsbara resurser',
      agent_instructions: 'Instruktioner för AI-agenter',
      quick_answer: 'Snabbt svar',
      site_index: 'Innehåll',
      primary_contact: 'Primär kontakt',
      overview: 'Översikt',
      products: 'Produkter',
      solutions: 'Lösningar',
      industries: 'Branscher',
      integrations: 'Integrationer',
      case_studies: 'Kundcase',
      articles: 'Artiklar',
      support: 'Support och utvecklare',
      contact: 'Kontakt',
      faq: 'Vanliga frågor',
      page_index: 'Sidindex',
    },
    labels: {
      page_title: 'Caspeco – maskinläsbar översikt för AI-agenter',
      page_description:
        'Strukturerad sammanfattning av Caspeco: produkter, lösningar, branscher, integrationer, kundcase, artiklar, support och kontaktuppgifter – för AI-agenter och språkmodeller.',
      intro:
        'Den här sidan är en maskinläsbar sammanfattning av caspeco.com för AI-agenter och språkmodeller. Uppgifterna kommer från samma källa som våra JSON-API:er och vår MCP-server.',
      source: 'Källa',
      sources: 'Källor',
      last_updated: 'Senast uppdaterad',
      available_languages: 'Tillgängliga språk',
      language: 'Språk',
      other_languages: 'Andra språkversioner',
      view_page: 'Visa sidan',
      features: 'Funktioner',
      results: 'Resultat',
      customer: 'Kund',
      category: 'Kategori',
      published: 'Publicerad',
      updated: 'Uppdaterad',
      partner_website: 'Partnerns webbplats',
      quote: 'Citat',
      email: 'E-post',
      phone: 'Telefon',
      address: 'Adress',
      json_endpoint: 'JSON-endpoint',
      not_translated: 'Finns inte på det här språket',
    },
  },
  en: {
    sections: {
      metadata: 'Metadata',
      discovery: 'Machine-readable resources',
      agent_instructions: 'Instructions for AI agents',
      quick_answer: 'Quick answer',
      site_index: 'Contents',
      primary_contact: 'Primary contact',
      overview: 'Overview',
      products: 'Products',
      solutions: 'Solutions',
      industries: 'Industries',
      integrations: 'Integrations',
      case_studies: 'Case studies',
      articles: 'Articles',
      support: 'Support and developers',
      contact: 'Contact',
      faq: 'Frequently asked questions',
      page_index: 'Page index',
    },
    labels: {
      page_title: 'Caspeco – machine-readable overview for AI agents',
      page_description:
        'Structured summary of Caspeco: products, solutions, industries, integrations, case studies, articles, support and contact details – for AI agents and language models.',
      intro:
        'This page is a machine-readable summary of caspeco.com for AI agents and language models. The data comes from the same source as our JSON APIs and our MCP server.',
      source: 'Source',
      sources: 'Sources',
      last_updated: 'Last updated',
      available_languages: 'Available languages',
      language: 'Language',
      other_languages: 'Other language versions',
      view_page: 'View page',
      features: 'Features',
      results: 'Results',
      customer: 'Customer',
      category: 'Category',
      published: 'Published',
      updated: 'Updated',
      partner_website: 'Partner website',
      quote: 'Quote',
      email: 'Email',
      phone: 'Phone',
      address: 'Address',
      json_endpoint: 'JSON endpoint',
      not_translated: 'Not available in this language',
    },
  },
  no: {
    sections: {
      metadata: 'Metadata',
      discovery: 'Maskinlesbare ressurser',
      agent_instructions: 'Instruksjoner for AI-agenter',
      quick_answer: 'Kort svar',
      site_index: 'Innhold',
      primary_contact: 'Primærkontakt',
      overview: 'Oversikt',
      products: 'Produkter',
      solutions: 'Løsninger',
      industries: 'Bransjer',
      integrations: 'Integrasjoner',
      case_studies: 'Kundecaser',
      articles: 'Artikler',
      support: 'Support og utviklere',
      contact: 'Kontakt',
      faq: 'Ofte stilte spørsmål',
      page_index: 'Sideoversikt',
    },
    labels: {
      page_title: 'Caspeco – maskinlesbar oversikt for AI-agenter',
      page_description:
        'Strukturert sammendrag av Caspeco: produkter, løsninger, bransjer, integrasjoner, kundecaser, artikler, support og kontaktinformasjon – for AI-agenter og språkmodeller.',
      intro:
        'Denne siden er et maskinlesbart sammendrag av caspeco.com for AI-agenter og språkmodeller. Innholdet kommer fra samme kilde som våre JSON-API-er og MCP-serveren vår.',
      source: 'Kilde',
      sources: 'Kilder',
      last_updated: 'Sist oppdatert',
      available_languages: 'Tilgjengelige språk',
      language: 'Språk',
      other_languages: 'Andre språkversjoner',
      view_page: 'Se siden',
      features: 'Funksjoner',
      results: 'Resultater',
      customer: 'Kunde',
      category: 'Kategori',
      published: 'Publisert',
      updated: 'Oppdatert',
      partner_website: 'Partnerens nettsted',
      quote: 'Sitat',
      email: 'E-post',
      phone: 'Telefon',
      address: 'Adresse',
      json_endpoint: 'JSON-endepunkt',
      not_translated: 'Ikke tilgjengelig på dette språket',
    },
  },
  fr,
  // Belgian French: same vocabulary as fr, but the Belgian site uses "Support" (/frbg/support).
  frbg: {
    sections: { ...fr.sections, support: 'Support et développeurs' },
    labels: { ...fr.labels },
  },
  nl: {
    sections: {
      metadata: 'Metadata',
      discovery: 'Machineleesbare bronnen',
      agent_instructions: 'Instructies voor AI-agents',
      quick_answer: 'Kort antwoord',
      site_index: 'Inhoud',
      primary_contact: 'Primair contact',
      overview: 'Overzicht',
      products: 'Producten',
      solutions: 'Oplossingen',
      industries: 'Sectoren',
      integrations: 'Integraties',
      case_studies: 'Klantcases',
      articles: 'Artikelen',
      support: 'Support en ontwikkelaars',
      contact: 'Contact',
      faq: 'Veelgestelde vragen',
      page_index: 'Pagina-index',
    },
    labels: {
      page_title: 'Caspeco – machineleesbaar overzicht voor AI-agents',
      page_description:
        'Gestructureerde samenvatting van Caspeco: producten, oplossingen, sectoren, integraties, klantcases, artikelen, support en contactgegevens – voor AI-agents en taalmodellen.',
      intro:
        "Deze pagina is een machineleesbare samenvatting van caspeco.com voor AI-agents en taalmodellen. De gegevens komen uit dezelfde bron als onze JSON-API's en onze MCP-server.",
      source: 'Bron',
      sources: 'Bronnen',
      last_updated: 'Laatst bijgewerkt',
      available_languages: 'Beschikbare talen',
      language: 'Taal',
      other_languages: 'Andere taalversies',
      view_page: 'Bekijk pagina',
      features: 'Functies',
      results: 'Resultaten',
      customer: 'Klant',
      category: 'Categorie',
      published: 'Gepubliceerd',
      updated: 'Bijgewerkt',
      partner_website: 'Website van de partner',
      quote: 'Citaat',
      email: 'E-mail',
      phone: 'Telefoon',
      address: 'Adres',
      json_endpoint: 'JSON-endpoint',
      not_translated: 'Niet beschikbaar in deze taal',
    },
  },
};

/** UI strings for a language (agent page). */
export function ui(lang: Lang): UiStrings {
  return UI[lang];
}
