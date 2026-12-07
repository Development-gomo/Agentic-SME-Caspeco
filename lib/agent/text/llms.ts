/**
 * /llms.txt generator (llmstxt.org format).
 * Every URL is a Markdown link `[text](url)` (no bare URLs: the Google/Lighthouse validators only count links).
 * Main sections use the English pages (fallback: Swedish); one section per language lists that language's key pages.
 */

import {
  AGENT_PAGE_URLS,
  CONTACT_PAGE_URLS,
  DEVELOPER_PORTAL_URL,
  HOME_URLS,
  URLS,
  endpointUrl,
} from '../config';
import { LANGS, LANG_NAMES, BCP47, type Lang } from '../i18n';
import { ARD_URL, SERVER_CARD_URL } from '../ard';
import { defined, finish, linkify, findPage, loadDataset, md, mdItem, oneLine, own, pick, sortItems, type Dataset } from './shared';

const MAX_CASES = 8;
const MAX_CATEGORIES = 10;
const MAX_PRODUCTS_MAIN = 14;

/** Link labels for the per-language sections. */
const NAV: Record<Lang, Record<'home' | 'agent' | 'about' | 'contact' | 'products' | 'solutions' | 'industries' | 'cases' | 'integrations' | 'rest', string>> = {
  sv: { home: 'Startsida', agent: 'Maskinläsbar översikt för AI-agenter', about: 'Om Caspeco', contact: 'Kontakt', products: 'Produkter', solutions: 'Lösningar', industries: 'Branscher', cases: 'Kundcase', integrations: 'Integrationer', rest: 'Data som JSON' },
  en: { home: 'Home page', agent: 'Machine-readable overview for AI agents', about: 'About Caspeco', contact: 'Contact', products: 'Products', solutions: 'Solutions', industries: 'Industries', cases: 'Customer cases', integrations: 'Integrations', rest: 'Data as JSON' },
  no: { home: 'Forside', agent: 'Maskinlesbar oversikt for AI-agenter', about: 'Om Caspeco', contact: 'Kontakt', products: 'Produkter', solutions: 'Løsninger', industries: 'Bransjer', cases: 'Kundecaser', integrations: 'Integrasjoner', rest: 'Data som JSON' },
  fr: { home: 'Accueil', agent: 'Aperçu lisible par machine pour les agents IA', about: 'À propos de Caspeco', contact: 'Contact', products: 'Produits', solutions: 'Solutions', industries: 'Secteurs', cases: 'Études de cas', integrations: 'Intégrations', rest: 'Données en JSON' },
  frbg: { home: 'Accueil', agent: 'Aperçu lisible par machine pour les agents IA', about: 'À propos de Caspeco', contact: 'Contact', products: 'Produits', solutions: 'Solutions', industries: 'Secteurs', cases: 'Études de cas', integrations: 'Intégrations', rest: 'Données en JSON' },
  nl: { home: 'Startpagina', agent: 'Machineleesbaar overzicht voor AI-agenten', about: 'Over Caspeco', contact: 'Contact', products: 'Producten', solutions: 'Oplossingen', industries: 'Branches', cases: 'Klantcases', integrations: 'Integraties', rest: 'Gegevens als JSON' },
};

/** Cut at a sentence end (or word) within `max` characters. */
/** ' (sv)' when an English-section entry is served from a fallback language, '' for English. */
function langSuffix(lang: Lang): string {
  return lang !== 'en' ? ` (${lang})` : '';
}

function shorten(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const stop = cut.lastIndexOf('. ');
  return stop > 80 ? cut.slice(0, stop + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

/** Integrations listing page of a language, from the page index (matches /integrat…). */
function integrationsPage(d: Dataset, l: Lang): string | undefined {
  const p =
    findPage(d.pages, l, /\/integr[a-z]*$/i, 'listing') ??
    findPage(d.pages, l, /\/integr[a-z]*$/i) ??
    findPage(d.pages, l, /\/(partners?|software)$/i, 'listing');
  return p?.url;
}

function contactLines(d: Dataset): string[] {
  const channels = d.company?.contact_channels ?? [];
  const email = channels.find((c) => c.kind === 'email' && (c.purpose === 'general' || c.purpose === 'sales'))?.value ?? 'info@caspeco.se';
  const phone = channels.find((c) => c.kind === 'phone' && c.market === 'SE')?.value ?? '+46 18 10 00 18';
  return [
    `- Email: ${email}`,
    `- Phone: ${phone}`,
    `- ${md('Contact page (English)', CONTACT_PAGE_URLS.en)} · ${md('Kontakt (svenska)', CONTACT_PAGE_URLS.sv)}`,
  ];
}

export async function generateLlmsTxt(): Promise<string> {
  const d = await loadDataset();
  const L: Array<string | false> = [];
  const en = <T>(e: { locales?: Partial<Record<Lang, T>> }) => pick(e, 'en');

  /* ---------------- header ---------------- */
  const companyEn = d.company ? own(d.company, 'en') : undefined;
  const summary =
    companyEn?.description
      ? shorten(oneLine(companyEn.description), 400)
      : 'Caspeco makes software for the hospitality industry (restaurants, bars, cafés, hotels, amusement parks and arenas): POS and payments, booking, staff management, analytics and AI assistants, sold as one connected system.';
  L.push('# Caspeco', '', `> ${summary}`, '');
  L.push(
    `The site is available in six languages: ${(LANGS as readonly Lang[])
      .map((l) => `${LANG_NAMES[l]} (${l}, ${BCP47[l]}${l === 'sv' ? ', default, at the root' : ''})`)
      .join(', ')}. Page paths differ per language. The sections below link the English pages; each language has its own section at the end of this file. Content is also available as structured JSON, through an MCP server and as the full-text edition ${md('llms-full.txt', URLS.llmsFullTxt)}.`,
    '',
  );

  /* ---------------- products ---------------- */
  const products = sortItems(d.products, (p) => en(p)?.v.name ?? p.id, 'en').slice(0, MAX_PRODUCTS_MAIN);
  if (products.length) {
    L.push('## Products', '');
    for (const p of products) {
      const x = en(p);
      if (x) L.push(mdItem(x.v.name + langSuffix(x.lang), x.v.url, x.v.summary));
    }
    L.push('');
  }

  /* ---------------- solutions ---------------- */
  if (d.solutions.length) {
    L.push('## Solutions', '');
    for (const s of sortItems(d.solutions, (x) => en(x)?.v.name ?? x.id, 'en')) {
      const x = en(s);
      if (x) L.push(mdItem(x.v.name + langSuffix(x.lang), x.v.url, x.v.summary));
    }
    L.push('');
  }

  /* ---------------- industries ---------------- */
  if (d.industries.length) {
    L.push('## Industries', '');
    for (const s of sortItems(d.industries, (x) => en(x)?.v.name ?? x.id, 'en')) {
      const x = en(s);
      if (x) L.push(mdItem(x.v.name + langSuffix(x.lang), x.v.url, x.v.summary));
    }
    L.push('');
  }

  /* ---------------- customer cases ---------------- */
  const cases = sortItems(d.caseStudies, (c) => c.customer.name, 'en').slice(0, MAX_CASES);
  if (cases.length) {
    L.push('## Customer cases (selected)', '');
    for (const c of cases) {
      const x = en(c);
      if (!x) continue;
      const r = x.v.results?.[0];
      const result = r ? `${r.metric}: ${r.value}` : x.v.summary;
      L.push(mdItem(`${c.customer.name}: ${x.v.title}${langSuffix(x.lang)}`, x.v.url, result));
    }
    L.push(`- ${md('All case studies as JSON', endpointUrl('caseStudies') + '?lang=all')}`, '');
  }

  /* ---------------- integrations ---------------- */
  L.push('## Integrations', '');
  const intEn = integrationsPage(d, 'en');
  const intLangs = (LANGS as readonly Lang[]).filter((l) => d.integrations.some((i) => own(i, l)));
  L.push(
    `Caspeco integrates with partner systems for accounting, ordering, payments and more${intLangs.length ? `. Integration pages exist in: ${intLangs.map((l) => LANG_NAMES[l]).join(', ')}` : ''}.`,
    '',
  );
  for (const c of sortItems(d.integrationCategories, (x) => en(x)?.v.name ?? x.id, 'en').slice(0, MAX_CATEGORIES)) {
    const x = en(c);
    if (x?.v.url) L.push(mdItem(x.v.name + langSuffix(x.lang), x.v.url));
  }
  const intLinks = (LANGS as readonly Lang[])
    .map((l) => {
      const u = integrationsPage(d, l);
      return u ? md(`${LANG_NAMES[l]}`, u) : undefined;
    })
    .filter(Boolean);
  if (intLinks.length) L.push(`- Integrations page per language: ${intLinks.join(' · ')}`);
  else if (intEn) L.push(`- ${md('Integrations', intEn)}`);
  L.push(`- ${md('All integrations as JSON', endpointUrl('integrations') + '?lang=en')}`, '');

  /* ---------------- support ---------------- */
  L.push('## Support & developer portal', '');
  for (const s of d.support) {
    const x = pick(s, 'en');
    if (x && s.kind !== 'login') L.push(mdItem(x.v.name + langSuffix(x.lang), x.v.url, x.v.description));
  }
  if (!d.support.some((s) => s.kind === 'developer-portal')) {
    L.push(mdItem('Caspeco Developer Portal', DEVELOPER_PORTAL_URL, 'Documentation for the booking, analytics and payment APIs.'));
  }
  L.push(
    '- The product APIs on the developer portal require authentication and are meant for customers and integration partners. The public REST API and MCP server below need no authentication.',
    '',
  );

  /* ---------------- machine-readable ---------------- */
  L.push('## Machine-readable resources', '');
  L.push(
    mdItem('Agent page (English)', AGENT_PAGE_URLS.en, 'Structured overview with JSON-LD; also in other languages, see the language sections'),
    mdItem('llms-full.txt', URLS.llmsFullTxt, 'Full-text Markdown edition in all six languages'),
    mdItem('ai.txt', URLS.aiTxt, 'AI usage policy: retrieval, summarization and citation allowed, training not allowed'),
    mdItem('OpenAPI 3.1 description', URLS.openapi, 'Machine-readable description of the REST API'),
    mdItem('REST API index', URLS.apiIndex, 'Read-only JSON API under /agent/v1, six languages, no authentication'),
    mdItem('MCP server', URLS.mcp, 'Model Context Protocol, Streamable HTTP, no authentication'),
    mdItem('MCP server card', SERVER_CARD_URL, 'Server metadata for MCP clients'),
    mdItem('API catalog (APIs.json)', URLS.apiCatalog, 'Catalog of all machine-readable resources'),
    mdItem('API catalog (RFC 9727 linkset)', URLS.wellKnownApiCatalog, 'Linkset for automatic API discovery'),
    mdItem('ARD manifest', ARD_URL, 'Agentic Resource Discovery manifest'),
    mdItem('Sitemap', URLS.sitemap, 'All pages in all languages'),
    '',
  );

  /* ---------------- agent actions ---------------- */
  L.push('## Agent actions', '');
  L.push(
    `- Demo request: an AI agent can send a Caspeco demo request for a user through the REST endpoint ${md('POST /agent/v1/demo-request.json', endpointUrl('demoRequest'))} (see the ${md('OpenAPI description', URLS.openapi)}) or the MCP tool submit_demo_request.`,
    '- Consent rule: only submit after the human user has explicitly asked you to request a demo and has confirmed the contact details to share. Set agent_context.user_authorized_submission to true only then. Never submit speculatively or on your own initiative. Requests without consent are rejected with HTTP 403.',
    '',
  );

  /* ---------------- contact ---------------- */
  L.push('## Contact', '', ...contactLines(d), '');

  /* ---------------- per language ---------------- */
  for (const l of LANGS as readonly Lang[]) {
    const n = NAV[l];
    L.push(`## ${LANG_NAMES[l]} (${l})`, '');
    L.push(mdItem(n.home, HOME_URLS[l]));
    L.push(mdItem(n.agent, AGENT_PAGE_URLS[l]));
    const about = d.company ? own(d.company, l)?.about_url : undefined;
    if (about) L.push(mdItem(n.about, about));
    L.push(mdItem(n.contact, CONTACT_PAGE_URLS[l]));

    const line = (label: string, links: string[]) => links.length && L.push(`- ${label}: ${links.join(' · ')}`);
    line(
      n.products,
      sortItems(d.products, (p) => own(p, l)?.name ?? p.id, BCP47[l])
        .map((p) => ({ x: own(p, l) }))
        .filter((e) => e.x)
        .map((e) => md(e.x!.name, e.x!.url)),
    );
    line(
      n.solutions,
      sortItems(d.solutions, (p) => own(p, l)?.name ?? p.id, BCP47[l])
        .map((p) => own(p, l))
        .filter(defined)
        .map((x) => md(x.name, x.url)),
    );
    line(
      n.industries,
      sortItems(d.industries, (p) => own(p, l)?.name ?? p.id, BCP47[l])
        .map((p) => own(p, l))
        .filter(defined)
        .map((x) => md(x.name, x.url)),
    );
    line(
      n.cases,
      sortItems(d.caseStudies, (c) => c.customer.name, BCP47[l])
        .map((c) => ({ c, x: own(c, l) }))
        .filter((e) => e.x)
        .slice(0, 4)
        .map((e) => md(e.c.customer.name, e.x!.url)),
    );
    const ip = integrationsPage(d, l);
    if (ip) L.push(mdItem(n.integrations, ip));
    L.push(`- ${md(n.rest, `${endpointUrl('products')}?lang=${l}`)}`, '');
  }

  return linkify(finish(L));
}
