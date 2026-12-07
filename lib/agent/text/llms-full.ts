/**
 * /llms-full.txt generator: all six languages in full (company, products with features, solutions,
 * industries, FAQ, customer cases with results, integrations, articles, support).
 * Markdown only; every URL is a Markdown link. Language blocks only contain content that exists in that language
 * (no cross-language copies).
 */

import { AGENT_PAGE_URLS, CONTACT_PAGE_URLS, DEVELOPER_PORTAL_URL, URLS, endpointUrl } from '../config';
import { LANGS, LANG_NAMES, BCP47, UI, type Lang } from '../i18n';
import { ARD_URL } from '../ard';
import { finish, linkify, loadDataset, md, mdItem, oneLine, own, sortItems, type Dataset } from './shared';

type HKey = 'company' | 'products' | 'solutions' | 'industries' | 'faq' | 'cases' | 'integrations' | 'articles' | 'support' | 'features' | 'results' | 'source' | 'contact' | 'answer' | 'categories';

/** Section headings per language. */
const H: Record<Lang, Record<HKey, string>> = {
  sv: { company: 'Om Caspeco', products: 'Produkter', solutions: 'Lösningar', industries: 'Branscher', faq: 'Vanliga frågor', cases: 'Kundcase', integrations: 'Integrationer', articles: 'Artiklar', support: 'Support och utvecklare', features: 'Funktioner', results: 'Resultat', source: 'Källa', contact: 'Kontakt', answer: 'Snabbt svar', categories: 'Kategorier' },
  en: { company: 'About Caspeco', products: 'Products', solutions: 'Solutions', industries: 'Industries', faq: 'Frequently asked questions', cases: 'Customer cases', integrations: 'Integrations', articles: 'Articles', support: 'Support and developers', features: 'Features', results: 'Results', source: 'Source', contact: 'Contact', answer: 'Quick answer', categories: 'Categories' },
  no: { company: 'Om Caspeco', products: 'Produkter', solutions: 'Løsninger', industries: 'Bransjer', faq: 'Vanlige spørsmål', cases: 'Kundecaser', integrations: 'Integrasjoner', articles: 'Artikler', support: 'Support og utviklere', features: 'Funksjoner', results: 'Resultater', source: 'Kilde', contact: 'Kontakt', answer: 'Kort svar', categories: 'Kategorier' },
  fr: { company: 'À propos de Caspeco', products: 'Produits', solutions: 'Solutions', industries: 'Secteurs', faq: 'Questions fréquentes', cases: 'Études de cas', integrations: 'Intégrations', articles: 'Articles', support: 'Assistance et développeurs', features: 'Fonctionnalités', results: 'Résultats', source: 'Source', contact: 'Contact', answer: 'Réponse rapide', categories: 'Catégories' },
  frbg: { company: 'À propos de Caspeco', products: 'Produits', solutions: 'Solutions', industries: 'Secteurs', faq: 'Questions fréquentes', cases: 'Études de cas', integrations: 'Intégrations', articles: 'Articles', support: 'Assistance et développeurs', features: 'Fonctionnalités', results: 'Résultats', source: 'Source', contact: 'Contact', answer: 'Réponse rapide', categories: 'Catégories' },
  nl: { company: 'Over Caspeco', products: 'Producten', solutions: 'Oplossingen', industries: 'Branches', faq: 'Veelgestelde vragen', cases: 'Klantcases', integrations: 'Integraties', articles: 'Artikelen', support: 'Support en ontwikkelaars', features: 'Functies', results: 'Resultaten', source: 'Bron', contact: 'Contact', answer: 'Kort antwoord', categories: 'Categorieën' },
};

interface Named {
  id: string;
  order?: number;
  locales?: Partial<Record<Lang, { name: string; summary: string; description?: string; url: string; benefits?: string[] }>>;
}

function languageBlock(d: Dataset, l: Lang): string[] {
  const h = H[l];
  const loc = BCP47[l];
  const out: string[] = [];
  out.push(`## ${LANG_NAMES[l]} (${l})`, '');
  out.push(`Language: ${loc}. ${md(UI[l].labels.page_title, AGENT_PAGE_URLS[l])} · ${md(h.contact, CONTACT_PAGE_URLS[l])}`, '');

  /* company */
  const c = d.company;
  const cl = c ? own(c, l) : undefined;
  if (c && cl) {
    out.push(`### ${h.company}`, '', oneLine(cl.description), '');
    if (cl.quick_answer?.length) out.push(`**${h.answer}**`, '', ...cl.quick_answer.map((q) => `- ${oneLine(q)}`), '');
    if (cl.pricing_policy?.summary) {
      out.push(`- ${oneLine(cl.pricing_policy.summary)}${cl.pricing_policy.url ? ` (${md(h.contact, cl.pricing_policy.url)})` : ''}`, '');
    }
    const facts = (c.facts ?? []).map((f) => ({ f, s: f.locales?.[l]?.statement })).filter((e) => e.s);
    for (const { f, s } of facts) out.push(`- ${oneLine(s)} (${md(h.source, f.source)})`);
    if (facts.length) out.push('');
  }

  /* products */
  const products = sortItems(d.products, (p) => own(p, l)?.name ?? p.id, loc)
    .map((p) => ({ p, x: own(p, l) }))
    .filter((e) => e.x);
  if (products.length) {
    out.push(`### ${h.products}`, '');
    for (const { p, x } of products) {
      out.push(`#### ${md(x!.name, x!.url)}`, '', oneLine(x!.summary), '');
      if (x!.description) out.push(oneLine(x!.description), '');
      if (x!.features?.length) {
        out.push(`${h.features}:`, '');
        for (const f of x!.features) out.push(`- **${oneLine(f.name)}**${f.description ? `: ${oneLine(f.description)}` : ''}`);
        out.push('');
      }
      out.push(`ID: ${p.id} · ${md('JSON', `${endpointUrl('products').replace(/\.json$/, '')}/${p.id}.json?lang=${l}`)}`, '');
    }
  }

  /* solutions & industries */
  const groups: Array<[string, Named[]]> = [
    [h.solutions, d.solutions as unknown as Named[]],
    [h.industries, d.industries as unknown as Named[]],
  ];
  for (const [heading, list] of groups) {
    const rows = sortItems(list, (e) => e.locales?.[l]?.name ?? e.id, loc)
      .map((e) => e.locales?.[l])
      .filter((x): x is NonNullable<typeof x> => !!x);
    if (!rows.length) continue;
    out.push(`### ${heading}`, '');
    for (const x of rows) {
      out.push(`#### ${md(x.name, x.url)}`, '', oneLine(x.summary), '');
      if (x.description) out.push(oneLine(x.description), '');
      if (x.benefits?.length) out.push(...x.benefits.map((b) => `- ${oneLine(b)}`), '');
    }
  }

  /* FAQ */
  const faq = d.faq.map((f) => ({ f, x: own(f, l) })).filter((e) => e.x);
  if (faq.length) {
    out.push(`### ${h.faq}`, '');
    const byTopic = new Map<string, typeof faq>();
    for (const e of faq) byTopic.set(e.f.topic, [...(byTopic.get(e.f.topic) ?? []), e]);
    for (const [topic, rows] of byTopic) {
      out.push(`#### ${topic}`, '');
      for (const { x } of rows) {
        out.push(`**${oneLine(x!.q)}**`, '', oneLine(x!.a), '', `${h.source}: ${md(x!.source_url, x!.source_url)}`, '');
      }
    }
  }

  /* cases */
  const cases = sortItems(d.caseStudies, (e) => e.customer.name, loc)
    .map((e) => ({ e, x: own(e, l) }))
    .filter((r) => r.x);
  if (cases.length) {
    out.push(`### ${h.cases}`, '');
    for (const { e, x } of cases) {
      out.push(`#### ${md(`${e.customer.name}: ${x!.title}`, x!.url)}`, '', oneLine(x!.summary), '');
      if (x!.results?.length) {
        out.push(`${h.results}:`, '');
        for (const r of x!.results) out.push(`- ${oneLine(r.metric)}: ${oneLine(r.value)}${r.context ? ` (${oneLine(r.context)})` : ''}`);
        out.push('');
      }
      if (x!.quote?.text) {
        const by = [x!.quote.author, x!.quote.role].filter(Boolean).join(', ');
        out.push(`> ${oneLine(x!.quote.text)}${by ? ` (${oneLine(by)})` : ''}`, '');
      }
    }
  }

  /* integrations */
  const cats = sortItems(d.integrationCategories, (e) => own(e, l)?.name ?? e.id, loc)
    .map((e) => ({ e, x: own(e, l) }))
    .filter((r) => r.x);
  const ints = sortItems(d.integrations, (e) => own(e, l)?.name ?? e.id, loc)
    .map((e) => ({ e, x: own(e, l) }))
    .filter((r) => r.x);
  if (cats.length || ints.length) {
    out.push(`### ${h.integrations}`, '');
    if (cats.length) {
      out.push(`${h.categories}:`, '');
      for (const { x } of cats) out.push(x!.url ? mdItem(x!.name, x!.url, x!.summary) : `- ${x!.name}`);
      out.push('');
    }
    for (const { x } of ints) out.push(mdItem(x!.name, x!.url, x!.summary));
    if (ints.length) out.push('');
  }

  /* articles */
  const arts = d.articles
    .map((e) => ({ e, x: own(e, l) }))
    .filter((r) => r.x)
    .sort((a, b) => b.x!.date.localeCompare(a.x!.date) || a.e.id.localeCompare(b.e.id));
  if (arts.length) {
    out.push(`### ${h.articles}`, '');
    for (const { x } of arts) out.push(`- ${md(x!.title, x!.url)} (${x!.date})${x!.summary ? `: ${oneLine(x!.summary)}` : ''}`);
    out.push('');
  }

  /* support */
  const sup = d.support.map((e) => ({ e, x: own(e, l) })).filter((r) => r.x);
  if (sup.length) {
    out.push(`### ${h.support}`, '');
    for (const { x } of sup) out.push(mdItem(x!.name, x!.url, x!.description));
    out.push('');
  }
  return out;
}

export async function generateLlmsFullTxt(): Promise<string> {
  const d = await loadDataset();
  const L: string[] = [];
  L.push(
    '# Caspeco: full content',
    '',
    '> Full-text edition of Caspeco content for AI systems. Caspeco makes connected software for the hospitality industry: POS and payments, booking, staff management, analytics and AI assistants. Every item links to the page it comes from. Six languages: Swedish (default), English, Norwegian, French, Belgian French and Dutch.',
    '',
    `Short version: ${md('llms.txt', URLS.llmsTxt)}. Structured data: ${md('OpenAPI description', URLS.openapi)}, ${md('REST API index', URLS.apiIndex)}, ${md('MCP server', URLS.mcp)}, ${md('API catalog', URLS.apiCatalog)}, ${md('ARD manifest', ARD_URL)}. Usage policy: ${md('ai.txt', URLS.aiTxt)} (retrieval, summarization and citation allowed; training not allowed).`,
    '',
    `Developer documentation for the authenticated product APIs (booking, analytics, payments) is on the ${md('Caspeco developer portal', DEVELOPER_PORTAL_URL)}.`,
    '',
    '## Languages',
    '',
    ...(LANGS as readonly Lang[]).map((l) => `- ${LANG_NAMES[l]} (${l}, ${BCP47[l]}): ${md(`${LANG_NAMES[l]} agent page`, AGENT_PAGE_URLS[l])}`),
    '',
  );
  for (const l of LANGS as readonly Lang[]) L.push(...languageBlock(d, l));
  return linkify(finish(L));
}
