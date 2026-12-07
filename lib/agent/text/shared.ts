/**
 * Shared helpers for the plain-text discovery files (llms.txt, llms-full.txt, ai.txt) and the
 * discovery JSON routes. Local on purpose: tiny HTTP helper + data access that tolerates either
 * `getRaw()` shape (DataFile `{items}` or a bare array).
 */

import { getRaw } from '../data';
import { fallbackChain, type Lang } from '../i18n';
import { CACHE_CONTROL_PUBLIC, CORS_HEADERS, LINK_HEADER } from '../config';
import type {
  Article,
  CaseStudy,
  Company,
  FaqItem,
  Industry,
  Integration,
  IntegrationCategory,
  PageEntry,
  Product,
  Solution,
  SupportResource,
} from '../types';

/* ------------------------------------------------------------------------------------------ */
/* Data access                                                                                 */
/* ------------------------------------------------------------------------------------------ */

async function items<T>(key: string): Promise<T[]> {
  const raw: unknown = await (getRaw as unknown as (k: string) => unknown)(key);
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)) {
    return (raw as { items: T[] }).items;
  }
  return [];
}

export interface Dataset {
  company: Company | undefined;
  products: Product[];
  solutions: Solution[];
  industries: Industry[];
  integrationCategories: IntegrationCategory[];
  integrations: Integration[];
  caseStudies: CaseStudy[];
  articles: Article[];
  faq: FaqItem[];
  support: SupportResource[];
  pages: PageEntry[];
}

/** Loads every agent-data file (keys are the `DATA_FILES` keys in config.ts). */
export async function loadDataset(): Promise<Dataset> {
  const [company, products, solutions, industries, integrationCategories, integrations, caseStudies, articles, faq, support, pages] =
    await Promise.all([
      items<Company>('company'),
      items<Product>('products'),
      items<Solution>('solutions'),
      items<Industry>('industries'),
      items<IntegrationCategory>('integrationCategories'),
      items<Integration>('integrations'),
      items<CaseStudy>('caseStudies'),
      items<Article>('articles'),
      items<FaqItem>('faq'),
      items<SupportResource>('support'),
      items<PageEntry>('pages'),
    ]);
  return {
    company: company[0],
    products,
    solutions,
    industries,
    integrationCategories,
    integrations,
    caseStudies,
    articles,
    faq,
    support,
    pages,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Locale access                                                                               */
/* ------------------------------------------------------------------------------------------ */

type WithLocales<T> = { locales?: Partial<Record<Lang, T>> };

/** Content in exactly `lang`, or undefined. */
export function own<T>(e: WithLocales<T>, lang: Lang): T | undefined {
  return e.locales?.[lang];
}

/** Content in `lang`, else the first language of its fallback chain that exists. */
export function pick<T>(e: WithLocales<T>, lang: Lang): { lang: Lang; v: T } | undefined {
  for (const l of fallbackChain(lang)) {
    const v = e.locales?.[l];
    if (v) return { lang: l, v };
  }
  return undefined;
}

/** Sort by `order`, then by localized label. */
export function sortItems<T extends { order?: number }>(list: T[], label: (item: T) => string, locale = 'sv'): T[] {
  return [...list].sort(
    (a, b) => (a.order ?? 9999) - (b.order ?? 9999) || label(a).localeCompare(label(b), locale),
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Markdown helpers                                                                            */
/* ------------------------------------------------------------------------------------------ */

/** Collapse whitespace/newlines so a value fits on one list line. */
export function oneLine(s: string | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

/** `[text](url)` — brackets in the text are removed; whitespace is collapsed. */
export function md(text: string, url: string): string {
  const t = oneLine(text).replace(/[[\]]/g, '');
  return `[${t || url}](${url.replace(/\)/g, '%29').replace(/\s/g, '%20')})`;
}

/** `- [text](url): description` */
export function mdItem(text: string, url: string, description?: string): string {
  const d = oneLine(description);
  return `- ${md(text, url)}${d ? `: ${d}` : ''}`;
}

export function defined<T>(x: T | undefined | null): x is T {
  return x !== undefined && x !== null;
}

/** Join non-empty lines, collapse 3+ newlines, end with a single newline. */
export function finish(lines: Array<string | undefined | false>): string {
  return (
    lines
      .filter((l): l is string => typeof l === 'string')
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n'
  );
}

/** Turn any remaining bare http(s) URL into a Markdown link (leaves existing links alone). */
export function linkify(text: string): string {
  return text.replace(/(?<![\]([<\[`"'])https?:\/\/[^\s)<>\]]+/g, (m) => {
    const trail = /[.,;:!?]+$/.exec(m)?.[0] ?? '';
    const url = trail ? m.slice(0, -trail.length) : m;
    return `[${url}](${url})${trail}`;
  });
}

/** Find a page of `lang` whose URL matches `re` (non-excluded). */
export function findPage(pages: PageEntry[], lang: Lang, re: RegExp, type?: PageEntry['type']): PageEntry | undefined {
  return pages.find((p) => p.lang === lang && !p.excluded && (!type || p.type === type) && re.test(p.url));
}

/* ------------------------------------------------------------------------------------------ */
/* HTTP                                                                                        */
/* ------------------------------------------------------------------------------------------ */

/** Static, publicly cacheable, CORS-open response. */
export function staticResponse(body: string, contentType: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': CACHE_CONTROL_PUBLIC,
      'X-Content-Type-Options': 'nosniff',
      Link: LINK_HEADER,
      ...CORS_HEADERS,
      ...extra,
    },
  });
}

export const TEXT_PLAIN = 'text/plain; charset=utf-8';
export const JSON_UTF8 = 'application/json; charset=utf-8';
