/**
 * Data loading for the agent page. The ONLY file in this folder that touches `lib/agent/data`.
 * Everything is read in the page language (single-language flattened views, untranslated items omitted).
 *
 * Page weight (review R-06): the long lists are capped (AGENT_PAGE_CAPS) and each capped section links to
 * the JSON endpoint that holds the full list. The visible HTML and the App Router's inlined RSC payload
 * both grow with every item, so the caps keep each language version small enough for LLM fetchers that
 * truncate long pages. The JSON-LD ItemLists and FAQPage use the same capped lists.
 */

import { endpointUrl } from '../../../lib/agent/config';
import {
  getCompany,
  getFaq,
  getSupport,
  listArticles,
  listCaseStudies,
  listIndustries,
  listIntegrations,
  listPages,
  listProducts,
  listSolutions,
} from '../../../lib/agent/data';
import type { Lang } from '../../../lib/agent/i18n';
import type {
  ArticleView,
  CaseStudyView,
  CompanyView,
  FaqView,
  IndustryView,
  IntegrationCategoryView,
  IntegrationView,
  PageEntry,
  ProductView,
  SolutionView,
  SupportView,
} from '../../../lib/agent/types';

/** Maximum items rendered per long list. Raise with care: every item adds HTML and RSC payload. */
export const AGENT_PAGE_CAPS = {
  articles: 20,
  integrations: 20,
  caseStudies: 10,
  faq: 25,
} as const;

/** A list as rendered on the page: the shown items, the full count and where the full list lives. */
export interface Capped<T> {
  items: T[];
  total: number;
  /** JSON endpoint with every item in this language. */
  allUrl: string;
}

export interface AgentPageData {
  lang: Lang;
  company: CompanyView | null;
  products: ProductView[];
  solutions: SolutionView[];
  industries: IndustryView[];
  integrations: Capped<IntegrationView>;
  integrationCategories: IntegrationCategoryView[];
  /** This language's own integrations page (when it publishes no partner pages), else undefined. */
  integrationsPageUrl?: string;
  cases: Capped<CaseStudyView>;
  articles: Capped<ArticleView>;
  faq: Capped<FaqView>;
  support: SupportView[];
  /** Pages in this language (non-excluded), for the page-index pointer; the list itself is not rendered. */
  pageCount: number;
  pagesUrl: string;
}

/** Items of an envelope, tolerant of the loader being sync or async. */
async function items<T>(p: unknown): Promise<T[]> {
  const env = (await p) as { items?: T[] } | null | undefined;
  return env?.items ?? [];
}

function cap<T>(list: T[], max: number, allUrl: string): Capped<T> {
  return { items: list.slice(0, max), total: list.length, allUrl };
}

/**
 * Round-robin selection over groups in data order (first item of every group, then the second, ...), so a
 * capped list still covers every group. The picked items keep their original order.
 */
function roundRobin<T>(list: T[], groupOf: (item: T) => string, max: number): T[] {
  if (list.length <= max) return list;
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const k = groupOf(item);
    groups.set(k, [...(groups.get(k) ?? []), item]);
  }
  const queues = [...groups.values()];
  const picked = new Set<T>();
  for (let round = 0; picked.size < max; round++) {
    let added = false;
    for (const q of queues) {
      const item = q[round];
      if (item === undefined) continue;
      picked.add(item);
      added = true;
      if (picked.size >= max) break;
    }
    if (!added) break;
  }
  return list.filter((item) => picked.has(item));
}

/** Normalised key for spotting the same question under different ids (trim, lowercase, collapse spaces, drop trailing ? . and spaces). */
function questionKey(q: string | undefined): string {
  return (q ?? '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[?.\s]+$/, '');
}

/** Keeps the first item of every distinct question (data order); items without question text are always kept. */
function uniqueQuestions(list: FaqView[]): FaqView[] {
  const seen = new Set<string>();
  return list.filter((f) => {
    const k = questionKey(f.q);
    if (!k) return true;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function loadAgentPageData(lang: Lang): Promise<AgentPageData> {
  const q = `?lang=${lang}`;
  const [companyEnv, products, solutions, industries, integrationsEnv, cases, articles, faq, support, pages] =
    await Promise.all([
      Promise.resolve(getCompany(lang)),
      items<ProductView>(listProducts(lang, {})),
      items<SolutionView>(listSolutions(lang, {})),
      items<IndustryView>(listIndustries(lang, {})),
      Promise.resolve(listIntegrations(lang, {})),
      items<CaseStudyView>(listCaseStudies(lang, {})),
      // Paginated collections: ask for the maximum page size (LIMITS.*.max) to get the true totals.
      items<ArticleView>(listArticles(lang, { limit: 200 } as never)),
      items<FaqView>(getFaq(lang, {})),
      items<SupportView>(getSupport(lang)),
      items<PageEntry>(listPages(lang, { limit: 1000 } as never)),
    ]);

  // The same question can exist under several topics with different answers (the API/MCP keep both); the page shows each question once.
  const faqUnique = uniqueQuestions(faq);
  const company = ((companyEnv as { item?: CompanyView } | null | undefined)?.item ?? null) as CompanyView | null;
  const intEnv = integrationsEnv as { items?: IntegrationView[]; categories?: IntegrationCategoryView[] };
  const integrations = intEnv?.items ?? [];
  const visiblePages = pages.filter((p) => !p.excluded && p.type !== 'campaign' && p.type !== 'thank-you');
  const ownIntegrationsPage = integrations.length
    ? undefined
    : visiblePages.find((p) => /integrat/i.test(p.url) || /integrat/i.test(p.title ?? ''));

  return {
    lang,
    company,
    products,
    solutions,
    industries,
    // Integrations: one per category first, so the capped list spans every category.
    integrations: {
      items: roundRobin(integrations, (it) => it.category_ids?.[0] ?? '', AGENT_PAGE_CAPS.integrations),
      total: integrations.length,
      allUrl: `${endpointUrl('integrations')}${q}`,
    },
    integrationCategories: intEnv?.categories ?? [],
    integrationsPageUrl: ownIntegrationsPage?.url,
    cases: cap(cases, AGENT_PAGE_CAPS.caseStudies, `${endpointUrl('caseStudies')}${q}`),
    articles: cap(articles, AGENT_PAGE_CAPS.articles, `${endpointUrl('articles')}${q}`),
    faq: {
      // FAQ: one per topic first, so the capped FAQ covers the company, every product, solution, industry and support.
      items: roundRobin(faqUnique, (f) => String(f.topic ?? ''), AGENT_PAGE_CAPS.faq),
      total: faqUnique.length,
      allUrl: `${endpointUrl('faq')}${q}`,
    },
    support,
    pageCount: visiblePages.length,
    pagesUrl: `${endpointUrl('pages')}${q}`,
  };
}

