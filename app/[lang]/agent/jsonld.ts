/**
 * JSON-LD @graph for the agent page: Organization, WebSite, WebPage (hasPart -> section ids), ItemList of
 * SoftwareApplication (products), ItemList of case studies, FAQPage. All @ids use the entity ids, so
 * `https://www.caspeco.com/agent#product-pos` is both the anchor and the node id.
 *
 * Organization and WebSite come from lib/agent/site-jsonld.ts; the main site embeds the same nodes from
 * caspeco-site/site-jsonld.json, exported from these pages (CHANGES-TO-EXISTING-CODE patch 10), so both
 * emit identical nodes with the same @ids.
 * The case-study ItemList and the FAQPage list exactly the (capped) items shown on the page.
 */

import { AGENT_PAGE_URLS, DATASET } from '../../../lib/agent/config';
import { AGENT_PAGE_SECTIONS, BCP47, ui, type Lang } from '../../../lib/agent/i18n';
import {
  ORGANIZATION_ID,
  WEBSITE_ID,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  jsonLdString,
} from '../../../lib/agent/site-jsonld';
import type { AgentPageData } from './load';

// Re-exported for existing imports (`@/app/[lang]/agent/jsonld`); new code should import lib/agent/site-jsonld.
export { ORGANIZATION_ID, WEBSITE_ID, jsonLdString };

export function buildJsonLd(data: AgentPageData): Record<string, unknown> {
  const lang: Lang = data.lang;
  const t = ui(lang);
  const pageUrl = AGENT_PAGE_URLS[lang];
  const pageId = `${pageUrl}#webpage`;

  const sectionHasPart = AGENT_PAGE_SECTIONS.map((sec) => ({
    '@type': 'WebPageElement',
    '@id': `${pageUrl}#${sec.id}`,
    name: t.sections[sec.key],
    url: `${pageUrl}#${sec.id}`,
  }));

  const webPage = {
    '@type': 'WebPage',
    '@id': pageId,
    url: pageUrl,
    name: t.labels.page_title,
    description: t.labels.page_description,
    inLanguage: BCP47[lang],
    dateModified: DATASET.dateModified,
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': ORGANIZATION_ID },
    mainEntity: { '@id': ORGANIZATION_ID },
    hasPart: sectionHasPart,
  };

  const productList = {
    '@type': 'ItemList',
    '@id': `${pageUrl}#products-list`,
    name: t.sections.products,
    numberOfItems: data.products.length,
    itemListElement: data.products.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'SoftwareApplication',
        '@id': `${pageUrl}#${p.id}`,
        name: p.name,
        url: p.url,
        applicationCategory: 'BusinessApplication',
        inLanguage: BCP47[lang],
        provider: { '@id': ORGANIZATION_ID },
      },
    })),
  };

  const cases = data.cases.items;
  const caseList = {
    '@type': 'ItemList',
    '@id': `${pageUrl}#case-studies-list`,
    name: t.sections.case_studies,
    numberOfItems: cases.length,
    itemListElement: cases.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Article',
        '@id': `${pageUrl}#${c.id}`,
        headline: c.title,
        description: c.summary,
        url: c.url,
        inLanguage: BCP47[lang],
        about: c.customer?.name ? { '@type': 'Organization', name: c.customer.name } : undefined,
        publisher: { '@id': ORGANIZATION_ID },
      },
    })),
  };

  const faq = data.faq.items;
  const faqPage = {
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq-page`,
    url: `${pageUrl}#faq`,
    inLanguage: BCP47[lang],
    mainEntity: faq.map((f) => ({
      '@type': 'Question',
      '@id': `${pageUrl}#${f.id}`,
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const graph: Record<string, unknown>[] = [buildOrganizationJsonLd(lang), buildWebSiteJsonLd(), webPage];
  if (data.products.length) graph.push(productList);
  if (cases.length) graph.push(caseList);
  if (faq.length) graph.push(faqPage);

  return { '@context': 'https://schema.org', '@graph': graph };
}
