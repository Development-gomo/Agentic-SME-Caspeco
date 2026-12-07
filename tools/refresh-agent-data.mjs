#!/usr/bin/env node
/**
 * refresh-agent-data.mjs - monthly (or CI) refresh of the Caspeco agent dataset. Free: plain HTTP, no Firecrawl.
 *
 * What it does
 *   1. Fetches https://www.caspeco.com/sitemap.xml and every listed page (throttled, ~2 requests/second).
 *   2. Extracts title, meta description, canonical, <html lang>, first h1, FAQPage JSON-LD, Article dates and the
 *      language-switcher alternates (<a hrefLang=... href=...>; links that fall back to a language home are ignored).
 *   3. Updates <data-dir>/pages.json   : adds new URLs (type by path rules ported from research/scripts/harvest.py),
 *                                         refreshes lastmod, marks URLs that left the sitemap with removed:true.
 *      Updates <data-dir>/articles.json: adds NEW articles only (existing curated entries are never touched).
 *      Updates <data-dir>/faq.json     : adds NEW questions only; changed answers are reported, never overwritten.
 *   4. Writes tools/refresh-report.md   : new / removed pages, changed titles, new FAQ, changed FAQ answers, fetch
 *      failures and items that need human curation (new products, cases, integrations, ...).
 *
 * It never touches curated fields (names, summaries, features, relations, ...) of existing entities, and it never
 * edits products/solutions/industries/integrations/case-studies/company/support. Bumps meta.generated_at only on
 * files it actually changed. After a refresh, bump DATASET.dateModified in caspeco-api/lib/agent/config.ts by hand.
 *
 * Usage:  node tools/refresh-agent-data.mjs [--dry-run] [--limit N] [--data-dir DIR] [--report FILE]
 *                                           [--base-url URL] [--changed-only] [--update-titles] [--verbose]
 *   --dry-run        fetch and report, but write no data file (the report is still written, marked as dry run)
 *   --limit N        only fetch the first N sitemap URLs (for trials; removals are NOT computed when limited)
 *   --data-dir DIR   default: ../caspeco-api/agent-data next to this script
 *   --changed-only   only fetch pages that are new or whose sitemap lastmod differs from pages.json
 *   --update-titles  also overwrite pages.json titles that changed (default: report only)
 *
 * Node 20+, ESM, no dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const UA = 'Caspeco-AgentData-Refresh/1.0';
const MIN_INTERVAL_MS = 500; // ~2 req/s
const TIMEOUT_MS = 25000;
const LANGS = ['sv', 'en', 'no', 'fr', 'frbg', 'nl'];

/* ------------------------------------------------------------------ args */
function parseArgs(argv) {
  const o = { dryRun: false, limit: 0, dataDir: path.resolve(HERE, '../caspeco-api/agent-data'), report: path.join(HERE, 'refresh-report.md'),
    baseUrl: 'https://www.caspeco.com', changedOnly: false, updateTitles: false, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) die(`Missing value for ${a}`); return v; };
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--limit') { o.limit = Number(val()); if (!Number.isInteger(o.limit) || o.limit < 1) die('--limit needs a positive integer'); }
    else if (a === '--data-dir') o.dataDir = path.resolve(val());
    else if (a === '--report') o.report = path.resolve(val());
    else if (a === '--base-url') o.baseUrl = val().replace(/\/+$/, '');
    else if (a === '--changed-only') o.changedOnly = true;
    else if (a === '--update-titles') o.updateTitles = true;
    else if (a === '--verbose') o.verbose = true;
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n/, '').replace(/^\/\*\*?|^ \* ?/gm, '')); process.exit(0); }
    else die(`Unknown argument: ${a}`);
  }
  return o;
}
function die(msg) { console.error(`error: ${msg}`); process.exit(2); }

/* ------------------------------------------------------------------ text helpers */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  ndash: '–', mdash: '—', hellip: '…', aring: 'å', Aring: 'Å', auml: 'ä', Auml: 'Ä', ouml: 'ö', Ouml: 'Ö',
  eacute: 'é', egrave: 'è', euro: '€', copy: '©', oslash: 'ø', aelig: 'æ' };
function decodeOnce(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}
function decode(s) { // also handles double-escaped entities (&amp;#8217;)
  let cur = String(s ?? '');
  for (let i = 0; i < 3; i++) { const next = decodeOnce(cur); if (next === cur) break; cur = next; }
  return cur;
}
const stripTags = (s) => s.replace(/<[^>]+>/g, ' ');
const clean = (s) => decode(stripTags(decode(s))).replace(/\s+/g, ' ').trim();
function transliterate(s) {
  return s.replace(/[åäÅÄ]/g, 'a').replace(/[öÖøØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function slugify(s, max = 80) {
  let out = transliterate(String(s)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (out.length > max) { out = out.slice(0, max); const i = out.lastIndexOf('-'); if (i > max * 0.5) out = out.slice(0, i); out = out.replace(/-+$/, ''); }
  return out;
}
function truncateWords(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const i = cut.lastIndexOf(' ');
  return (i > max * 0.5 ? cut.slice(0, i) : cut).replace(/[\s,;:.-]+$/, '') + '…';
}
const normQ = (q) => transliterate(decode(q)).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const normA = (a) => decode(a).replace(/\s+/g, ' ').trim();

/* ------------------------------------------------------------------ URL helpers (ported from harvest.py) */
function norm(u) {
  const p = new URL(u);
  let pathname = p.pathname || '/';
  if (pathname !== '/') pathname = pathname.replace(/\/+$/, '');
  return `${p.protocol}//${p.host.toLowerCase()}${pathname}`;
}
const langOf = (u) => { const m = /^\/(en|no|fr|frbg|nl)(?:\/|$)/.exec(new URL(u).pathname); return m ? m[1] : 'sv'; };
function restPath(u) {
  const p = new URL(u).pathname;
  const m = /^\/(en|no|fr|frbg|nl)(\/.*|$)/.exec(p);
  return (m ? m[2] : p).replace(/^\/+|\/+$/g, '');
}
const TYPE_SLUGS = {
  thank: 'tack takk thank-you merci bedankt bedankt-voor-uw-aanvraag',
  campaign: 'world-cup-beer-index nattsudd',
  legal: 'villkor integritet privacy privacy-policy cookie cookie-policy gdpr politique-de-confidentialite personvern privacybeleid algemene-voorwaarden conditions-generales terms',
  contact: 'kontakt contact-us contactez-nous contact neem-contact-op kontakt-oss',
  about: 'a-propos-de-nous about-us story caspeco-press om-oss over-ons a-propos',
  careers: 'karriar careers jobb jobs vacatures emplois karriere',
  support: 'support hjalpcenter help-center assistance dokument document hulp helpcenter hjelpesenter documents',
  integrations: 'integrationer integrations integraties',
  caseIndex: 'klantencases kundcase case-studies kasusstudier etude-de-cas etudes-de-cas klantcases klantcase',
  articleIndex: 'nieuws nyheter news articles artikelen artiklar artikler',
};
for (const k of Object.keys(TYPE_SLUGS)) TYPE_SLUGS[k] = new Set(TYPE_SLUGS[k].split(' '));
const SEG1 = {
  product: new Set(['produkt', 'product', 'produit']),
  industry: new Set(['bransch', 'bransje', 'industry', 'secteur', 'branche']),
  solution: new Set(['solutions', 'losningar', 'loesninger']),
  case: new Set(['case']),
  article: new Set(['artiklar', 'artikler', 'articles', 'artikelen', 'article']),
  partner: new Set(['partner']),
  partnerCategory: new Set(['partner-category']),
};
/** harvest.py page_type (first match wins). */
function classifyRaw(url) {
  const r = restPath(url);
  if (!r) return 'home';
  const segs = r.split('/');
  const s1 = segs[0];
  if (SEG1.partnerCategory.has(s1)) return 'partner-category';
  for (const t of ['product', 'industry', 'solution', 'case', 'article', 'partner']) if (SEG1[t].has(s1) && segs.length > 1) return t;
  if (segs.length === 1) {
    const base = s1.replace(/(-2)+$/, '');
    const table = [['thank', 'thank-you'], ['campaign', 'campaign'], ['legal', 'legal'], ['contact', 'contact'], ['about', 'about'],
      ['careers', 'careers'], ['support', 'support'], ['integrations', 'integrations'], ['caseIndex', 'case-index'], ['articleIndex', 'article-index']];
    for (const [key, name] of table) if (TYPE_SLUGS[key].has(base)) return name;
    if (/funktion|functions|features|fonctionnalit|functies/.test(base)) return 'feature';
    return 'landing';
  }
  return 'other';
}
/** Map harvest.py types onto the PageType union of caspeco-api/lib/agent/types.ts. */
const PAGE_TYPE_MAP = { home: 'home', 'thank-you': 'thank-you', campaign: 'campaign', product: 'product', industry: 'industry', solution: 'solution',
  case: 'case-study', 'case-index': 'listing', article: 'article', 'article-index': 'listing', 'partner-category': 'integration-category',
  partner: 'integration', integrations: 'listing', legal: 'legal', contact: 'contact', about: 'about', careers: 'careers', support: 'support',
  feature: 'feature', landing: 'landing', other: 'other' };
function classify(url) {
  const raw = classifyRaw(url);
  const type = /\/agent$/.test(new URL(url).pathname) ? 'agent' : PAGE_TYPE_MAP[raw];
  let excluded, reason;
  if (/(-2)+$/.test(restPath(url))) { excluded = true; reason = 'duplicate'; }
  else if (raw === 'campaign') { excluded = true; reason = 'campaign'; }
  else if (raw === 'thank-you') { excluded = true; reason = 'thank-you'; }
  return { raw, type, excluded, reason };
}
const isAgentPageUrl = (u) => /^\/(?:(?:en|no|fr|frbg|nl)\/)?agent$/.test(new URL(u).pathname);

/* ------------------------------------------------------------------ fetching */
let nextSlot = 0;
async function throttle() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_INTERVAL_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
}
async function fetchText(url) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await throttle();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xml;q=0.9,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status >= 500 && attempt === 1) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      return { status: res.status, finalUrl: res.url || url, text: await res.text(), error: '' };
    } catch (e) {
      if (attempt === 2) return { status: 0, finalUrl: url, text: '', error: e?.name === 'TimeoutError' ? 'timeout' : String(e?.cause?.code || e?.message || e) };
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  return { status: 0, finalUrl: url, text: '', error: 'unreachable' };
}

/* ------------------------------------------------------------------ HTML extraction */
function attrs(tag) {
  const out = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  const body = tag.replace(/^<[^\s>\/]+/, '').replace(/\/?>$/, '');
  let m;
  while ((m = re.exec(body))) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}
function metaContent(html, key) {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if ((a.name || a.property || '').toLowerCase() === key && a.content !== undefined) return a.content.replace(/\s+/g, ' ').trim();
  }
  return '';
}
function* walkJson(o) {
  if (Array.isArray(o)) { for (const v of o) yield* walkJson(v); return; }
  if (o && typeof o === 'object') { yield o; for (const v of Object.values(o)) yield* walkJson(v); }
}
const hasType = (o, t) => o && (o['@type'] === t || (Array.isArray(o['@type']) && o['@type'].includes(t)));
function extractPage(html, url) {
  const title = clean((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');
  const h1m = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  let canonical = '';
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) { const a = attrs(m[0]); if ((a.rel || '').toLowerCase().includes('canonical') && a.href) { canonical = a.href; break; } }
  const htmlLang = attrs((/<html\b[^>]*>/i.exec(html) || [''])[0]).lang || '';
  // JSON-LD
  const ld = [];
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { ld.push(JSON.parse(m[1].trim())); } catch { /* ignore unparsable block */ }
  }
  const faq = [];
  let datePublished = '';
  for (const block of ld) for (const o of walkJson(block)) {
    if (hasType(o, 'FAQPage')) {
      for (const q of [].concat(o.mainEntity || [])) {
        if (!q || !q.name) continue;
        const ans = [].concat(q.acceptedAnswer || [])[0];
        faq.push({ q: clean(q.name), a: clean(typeof ans === 'object' && ans ? ans.text || '' : String(ans || '')) });
      }
    }
    if (!datePublished && (hasType(o, 'Article') || hasType(o, 'BlogPosting') || hasType(o, 'NewsArticle')) && typeof o.datePublished === 'string') datePublished = o.datePublished.slice(0, 10);
  }
  if (!datePublished) { const m = /<meta\b[^>]*property=["']article:published_time["'][^>]*content=["']([^"']+)/i.exec(html); if (m) datePublished = m[1].slice(0, 10); }
  // language switcher alternates
  const alternates = {};
  const srcRest = restPath(url);
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    if (!a.hreflang || !a.href) continue;
    let target;
    try { target = norm(new URL(a.href, url).href); } catch { continue; }
    if (new URL(target).host !== new URL(url).host) continue;
    if (restPath(target) === '' && srcRest !== '') continue; // fallback to language home = no translation
    const l = langOf(target);
    if (LANGS.includes(l)) alternates[l] = target;
  }
  return { title, description: metaContent(html, 'description') || metaContent(html, 'og:description'), canonical, htmlLang,
    h1: h1m ? clean(h1m[1]) : '', faq, alternates, datePublished };
}
const cleanTitle = (t) => t.replace(/\s*[|–—-]\s*Caspeco\s*$/i, '').trim();

/* ------------------------------------------------------------------ data files */
function readData(file, defaults) {
  const p = path.join(opts.dataDir, file);
  if (!fs.existsSync(p)) return { p, existed: false, data: { meta: { version: '1.0.0', generated_at: '', sources: [], ...defaults }, items: [] } };
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!data || !Array.isArray(data.items)) die(`${p} does not have the {meta, items} shape`);
  data.meta = data.meta || { version: '1.0.0', generated_at: '', sources: [] };
  return { p, existed: true, data };
}
function writeData(f, nowIso) {
  f.data.meta.generated_at = nowIso;
  fs.mkdirSync(path.dirname(f.p), { recursive: true });
  fs.writeFileSync(f.p, JSON.stringify(f.data, null, 2) + '\n', 'utf8');
}
function addSource(meta, url) {
  meta.sources = Array.isArray(meta.sources) ? meta.sources : [];
  if (!meta.sources.includes(url)) meta.sources.push(url);
}

/* ------------------------------------------------------------------ main */
const opts = parseArgs(process.argv.slice(2));
const log = (...a) => console.log(...a);
const vlog = (...a) => { if (opts.verbose) console.log(...a); };
const today = new Date().toISOString().slice(0, 10);
const nowIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

async function main() {
  log(`Caspeco agent-data refresh${opts.dryRun ? ' (DRY RUN)' : ''}\n  data dir: ${opts.dataDir}\n  site:     ${opts.baseUrl}`);
  if (!fs.existsSync(opts.dataDir) && !opts.dryRun) log('  note: data dir does not exist yet, it will be created.');

  // 1. sitemap
  const sm = await fetchText(`${opts.baseUrl}/sitemap.xml`);
  if (sm.status !== 200) die(`sitemap.xml returned ${sm.status} ${sm.error}`);
  let sitemap = [];
  for (const m of sm.text.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = /<loc>([\s\S]*?)<\/loc>/.exec(m[1]);
    if (!loc) continue;
    const lm = /<lastmod>([\s\S]*?)<\/lastmod>/.exec(m[1]);
    let url;
    try { url = norm(decode(loc[1].trim())); } catch { continue; }
    sitemap.push({ url, lastmod: lm ? lm[1].trim().slice(0, 10) : '' });
  }
  const seen = new Set();
  sitemap = sitemap.filter((e) => (seen.has(e.url) ? false : seen.add(e.url)));
  if (!sitemap.length) die('sitemap.xml contained no <url> entries');
  log(`  sitemap:  ${sitemap.length} URLs`);

  const pagesF = readData('pages.json');
  const articlesF = readData('articles.json');
  const faqF = readData('faq.json');
  const pages = pagesF.data.items;
  const pageByUrl = new Map(pages.map((p) => [p.url, p]));

  const limited = opts.limit > 0;
  const toFetch = [];
  for (const e of sitemap) {
    const ex = pageByUrl.get(e.url);
    if (opts.changedOnly && ex && !ex.removed && (ex.lastmod || '') === e.lastmod && e.lastmod) continue;
    toFetch.push(e);
  }
  const queue = limited ? toFetch.slice(0, opts.limit) : toFetch;
  log(`  fetching: ${queue.length} pages (~${Math.ceil((queue.length * MIN_INTERVAL_MS) / 60000)} min)`);

  // 2. fetch + extract
  const info = new Map(); // url -> extract
  const failures = [];
  let n = 0;
  for (const e of queue) {
    const r = await fetchText(e.url);
    n++;
    if (n % 50 === 0) log(`    ${n}/${queue.length}`);
    if (r.status !== 200) { failures.push({ url: e.url, status: r.status, error: r.error }); vlog(`  FAIL ${r.status} ${e.url}`); continue; }
    const x = extractPage(r.text, norm(r.finalUrl) === e.url ? e.url : r.finalUrl);
    x.redirectedTo = norm(r.finalUrl) !== e.url ? norm(r.finalUrl) : '';
    info.set(e.url, x);
  }

  // 3. pages.json
  const report = { newPages: [], removed: [], restored: [], changedTitles: [], newFaq: [], changedFaq: [], newArticles: [], translationsOfExistingArticles: [], curation: [], failures, lastmodUpdated: 0 };
  const sitemapUrls = new Set(sitemap.map((e) => e.url));
  const usedGroupIds = new Set(pages.map((p) => p.group_id).filter(Boolean));
  const groupOfUrl = new Map(pages.map((p) => [p.url, p.group_id]));

  const newEntries = sitemap.filter((e) => !pageByUrl.has(e.url) && info.has(e.url)); // failed fetches are reported, not added
  // union-find over new URLs via alternates (also joins existing groups)
  const parent = new Map(newEntries.map((e) => [e.url, e.url]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const e of newEntries) for (const t of Object.values(info.get(e.url)?.alternates || {})) if (parent.has(t)) parent.set(find(e.url), find(t));
  const comps = new Map();
  for (const e of newEntries) { const r = find(e.url); if (!comps.has(r)) comps.set(r, []); comps.get(r).push(e.url); }

  const existingArticleByUrl = new Map();
  const existingArticleIds = new Set();
  for (const a of articlesF.data.items) { existingArticleIds.add(a.id); for (const loc of Object.values(a.locales || {})) if (loc?.url) existingArticleByUrl.set(norm(loc.url), a); }
  const allIds = new Set([...existingArticleIds, ...faqF.data.items.map((f) => f.id)]);

  const deriveSlug = (urls) => {
    const pick = (l) => urls.find((u) => langOf(u) === l);
    const u = pick('en') || pick('sv') || urls.slice().sort((a, b) => LANGS.indexOf(langOf(a)) - LANGS.indexOf(langOf(b)))[0];
    return slugify(restPath(u).split('/').pop() || 'home', 100);
  };
  const uniqueId = (base, used) => { let id = base, i = 2; while (used.has(id)) id = `${base.slice(0, 118)}-${i++}`; used.add(id); return id; };
  const fitId = (prefix, slug) => (prefix + slug).slice(0, 120).replace(/-+$/, '');

  const newArticleGroups = [];
  for (const urls of comps.values()) {
    const sorted = urls.slice().sort((a, b) => LANGS.indexOf(langOf(a)) - LANGS.indexOf(langOf(b)));
    // reuse the group of an existing translation, if the switcher points at one
    let gid = '';
    for (const u of sorted) for (const t of Object.values(info.get(u)?.alternates || {})) if (!gid && groupOfUrl.has(t)) gid = groupOfUrl.get(t);
    const types = sorted.map((u) => classify(u));
    const isArticle = types.some((t) => t.type === 'article' && !t.excluded);
    let entityId = '';
    if (!gid) {
      const slug = deriveSlug(sorted);
      if (isArticle) {
        const base = fitId('article-', slug);
        let id = base, i = 2;
        while (usedGroupIds.has(id) || allIds.has(id)) id = `${base.slice(0, 116)}-${i++}`;
        usedGroupIds.add(id); allIds.add(id);
        gid = entityId = id;
      }
      else gid = uniqueId(fitId('page-', slug), usedGroupIds);
    }
    for (const u of sorted) {
      const c = classify(u);
      const x = info.get(u);
      const entry = { url: u, lang: langOf(u), type: c.type, title: x ? cleanTitle(x.title) || x.h1 : '', group_id: gid };
      const lm = sitemap.find((e) => e.url === u)?.lastmod;
      if (lm) entry.lastmod = lm;
      if (entityId && c.type === 'article' && !c.excluded) entry.entity_id = entityId;
      if (c.excluded) { entry.excluded = true; entry.excluded_reason = c.reason; }
      pages.push(entry);
      pageByUrl.set(u, entry);
      groupOfUrl.set(u, gid);
      report.newPages.push({ ...entry, raw: c.raw });
      if (!c.excluded && ['product', 'solution', 'industry', 'case-study', 'integration', 'integration-category'].includes(c.type)) {
        report.curation.push({ url: u, lang: entry.lang, what: `new ${c.type} page`, title: entry.title, note: `needs a curated entity or a new locale in ${{ product: 'products', solution: 'solutions', industry: 'industries', 'case-study': 'case-studies', integration: 'integrations', 'integration-category': 'integration-categories' }[c.type]}.json` });
      } else if (!c.excluded && ['landing', 'feature'].includes(c.raw)) {
        report.curation.push({ url: u, lang: entry.lang, what: `new unclassified ${c.raw} page (type "other")`, title: entry.title, note: 'check whether it is a new product, feature or solution' });
      }
    }
    if (isArticle && entityId) newArticleGroups.push({ id: entityId, urls: sorted.filter((u) => { const c = classify(u); return c.type === 'article' && !c.excluded; }) });
  }

  // existing pages: lastmod, restored, titles, removed
  for (const e of sitemap) {
    const ex = pageByUrl.get(e.url);
    if (!ex || report.newPages.some((p) => p.url === e.url)) continue;
    if (ex.removed) { delete ex.removed; delete ex.removed_on; report.restored.push(e.url); }
    if (e.lastmod && ex.lastmod !== e.lastmod) { ex.lastmod = e.lastmod; report.lastmodUpdated++; }
    const x = info.get(e.url);
    if (x) {
      const t = cleanTitle(x.title) || x.h1;
      if (t && ex.title && t !== ex.title) {
        report.changedTitles.push({ url: e.url, old: ex.title, new: t });
        if (opts.updateTitles) ex.title = t;
      } else if (t && !ex.title) ex.title = t;
    }
  }
  if (!limited) {
    for (const p of pages) {
      if (sitemapUrls.has(p.url) || isAgentPageUrl(p.url)) continue;
      if (/^https?:\/\/developers\./.test(p.url)) continue;
      if (!p.removed) { p.removed = true; p.removed_on = today; report.removed.push({ url: p.url, title: p.title, type: p.type }); }
    }
  }
  pages.sort((a, b) => (LANGS.indexOf(a.lang) - LANGS.indexOf(b.lang)) || (a.url < b.url ? -1 : 1));

  // 4. articles.json (new only)
  const usedArticleIds = new Set(allIds);
  for (const g of newArticleGroups) {
    const locales = {};
    for (const u of g.urls) {
      const x = info.get(u);
      if (!x) continue;
      const l = langOf(u);
      const title = x.h1 || cleanTitle(x.title);
      const lm = sitemap.find((e) => e.url === u)?.lastmod;
      const date = x.datePublished || lm || today;
      locales[l] = { title, summary: truncateWords(x.description || title, 300), url: u, date, date_kind: x.datePublished ? 'published' : 'lastmod' };
    }
    if (!Object.keys(locales).length) continue;
    const item = { id: g.id, locales, sources: g.urls.slice() };
    articlesF.data.items.push(item);
    report.newArticles.push({ id: g.id, urls: g.urls, titles: Object.fromEntries(Object.entries(locales).map(([l, v]) => [l, v.title])) });
    report.curation.push({ url: g.urls[0], lang: langOf(g.urls[0]), what: 'new article (added automatically)', title: Object.values(locales)[0].title, note: 'optionally add topics[] and product_ids[]; date is the sitemap lastmod unless date_kind is "published"' });
    for (const u of g.urls) addSource(articlesF.data.meta, u);
    usedArticleIds.add(g.id);
  }
  // new article pages that belong to an EXISTING article group (a new translation): report only
  for (const p of report.newPages) {
    if (p.type !== 'article' || p.excluded) continue;
    if (newArticleGroups.some((g) => g.urls.includes(p.url))) continue;
    const art = articlesF.data.items.find((a) => a.id === p.group_id) || [...Object.values(info.get(p.url)?.alternates || {})].map((t) => existingArticleByUrl.get(t)).find(Boolean);
    if (art) report.translationsOfExistingArticles.push({ url: p.url, lang: p.lang, id: art.id });
  }

  // 5. faq.json (new Q&A only; changed answers reported)
  const faqIndex = new Map(); // `${lang}|${normQ}` -> {item, locale}
  for (const f of faqF.data.items) for (const [l, loc] of Object.entries(f.locales || {})) if (loc?.q) faqIndex.set(`${l}|${normQ(loc.q)}`, { item: f, loc });
  const topicOf = (url) => {
    const r = restPath(url).toLowerCase();
    if (/kassa|pos|kasse|caisse|kassasysteem/.test(r)) return 'pos';
    if (/bokning|booking|reserv|bestilling|boek/.test(r)) return 'booking';
    if (/personal|staff|personnel|bemanning|schedul|personeel/.test(r)) return 'staff';
    if (/analys|analytic|rapport/.test(r)) return 'analytics';
    if (/casper|assistant|assistent|\bai\b/.test(r)) return 'ai';
    return 'general';
  };
  const usedFaqIds = new Set(allIds);
  for (const [url, x] of info) {
    if (!x.faq.length) continue;
    const c = classify(url);
    if (c.excluded) continue;
    const l = langOf(url);
    for (const qa of x.faq) {
      if (!qa.q || !qa.a) continue;
      const hit = faqIndex.get(`${l}|${normQ(qa.q)}`);
      if (hit) {
        if (normA(hit.loc.a) !== normA(qa.a)) report.changedFaq.push({ id: hit.item.id, lang: l, url, q: qa.q, old: hit.loc.a, new: qa.a });
        continue;
      }
      const topic = topicOf(url);
      const words = normQ(qa.q).split(' ').filter(Boolean).slice(0, 6).join('-');
      const id = uniqueId(fitId(`faq-${topic}-`, slugify(words, 80)), usedFaqIds);
      const item = { id, topic, locales: { [l]: { q: qa.q, a: qa.a, source_url: url } }, sources: [url] };
      faqF.data.items.push(item);
      faqIndex.set(`${l}|${normQ(qa.q)}`, { item, loc: item.locales[l] });
      addSource(faqF.data.meta, url);
      report.newFaq.push({ id, lang: l, url, q: qa.q, topic });
    }
  }
  if (report.newFaq.length) report.curation.push({ url: '', lang: '', what: `${report.newFaq.length} new FAQ item(s) added with a single locale and a guessed topic`, title: '', note: 'merge translations of the same question into one item and set topic / product_ids' });

  // 6. write
  const changed = [];
  const dirty = { pages: report.newPages.length || report.removed.length || report.restored.length || report.lastmodUpdated || (opts.updateTitles && report.changedTitles.length) || !pagesF.existed,
    articles: report.newArticles.length > 0, faq: report.newFaq.length > 0 };
  if (!opts.dryRun) {
    if (dirty.pages) { addSource(pagesF.data.meta, `${opts.baseUrl}/sitemap.xml`); writeData(pagesF, nowIso); changed.push('pages.json'); }
    if (dirty.articles) { writeData(articlesF, nowIso); changed.push('articles.json'); }
    if (dirty.faq) { writeData(faqF, nowIso); changed.push('faq.json'); }
  }
  fs.writeFileSync(opts.report, renderReport(report, { changed, dirty, sitemapCount: sitemap.length, fetched: queue.length, limited }), 'utf8');

  log(`\nDone${opts.dryRun ? ' (dry run, no data files written)' : ''}.`);
  log(`  new pages: ${report.newPages.length} | removed: ${report.removed.length} | restored: ${report.restored.length} | changed titles: ${report.changedTitles.length}`);
  log(`  new articles: ${report.newArticles.length} | new FAQ: ${report.newFaq.length} | changed FAQ answers: ${report.changedFaq.length} | fetch failures: ${failures.length}`);
  log(`  needs curation: ${report.curation.length}`);
  if (changed.length) log(`  wrote: ${changed.join(', ')}  (remember to bump DATASET.dateModified in caspeco-api/lib/agent/config.ts)`);
  log(`  report: ${opts.report}`);
}

/* ------------------------------------------------------------------ report */
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
function renderReport(r, ctx) {
  const L = [];
  const P = (s = '') => L.push(s);
  P('# Agent data refresh report');
  P();
  P(`Generated ${nowIso} by tools/refresh-agent-data.mjs${opts.dryRun ? ' (DRY RUN: no data file was modified)' : ''}.`);
  P(`Sitemap URLs: ${ctx.sitemapCount}. Pages fetched: ${ctx.fetched}${ctx.limited ? ` (limited by --limit ${opts.limit}; removals not computed)` : ''}${opts.changedOnly ? ' (--changed-only)' : ''}.`);
  P(ctx.changed.length ? `Files written: ${ctx.changed.join(', ')}. Bump DATASET.dateModified in caspeco-api/lib/agent/config.ts.` : 'No data file written.');
  P();
  const section = (title, rows, fmt, empty = 'None.') => { P(`## ${title} (${rows.length})`); P(); if (!rows.length) P(empty); else rows.forEach((x) => P(fmt(x))); P(); };
  section('New pages', r.newPages, (p) => `- [${p.lang}] ${p.url} - ${p.type}${p.excluded ? ` (excluded: ${p.excluded_reason})` : ''} - "${p.title}" - group ${p.group_id}`);
  section('Removed pages (no longer in the sitemap; marked removed:true in pages.json)', r.removed, (p) => `- ${p.url} - ${p.type} - "${p.title}"`);
  if (r.restored.length) section('Pages back in the sitemap (removed flag cleared)', r.restored, (u) => `- ${u}`);
  section(`Changed titles${opts.updateTitles ? ' (pages.json updated)' : ' (reported only; use --update-titles to apply)'}`, r.changedTitles, (t) => `- ${t.url}\n  - was: "${t.old}"\n  - now: "${t.new}"`);
  section('New articles (added to articles.json)', r.newArticles, (a) => `- ${a.id}: ${Object.entries(a.titles).map(([l, t]) => `[${l}] ${t}`).join(' / ')}`);
  section('New article URLs that are translations of an existing article (not merged automatically)', r.translationsOfExistingArticles, (t) => `- [${t.lang}] ${t.url} -> add a "${t.lang}" locale to ${t.id}`);
  section('New FAQ (added to faq.json, one locale each)', r.newFaq, (f) => `- ${f.id} [${f.lang}] "${f.q}" (${f.url})`);
  section('FAQ answers that changed on the live site (NOT overwritten: review and update the curated text)', r.changedFaq,
    (f) => `- ${f.id} [${f.lang}] "${f.q}" (${f.url})\n  - curated: ${esc(f.old).slice(0, 300)}\n  - live:    ${esc(f.new).slice(0, 300)}`);
  section('Items needing human curation', r.curation, (c) => `- ${c.what}${c.url ? `: [${c.lang}] ${c.url}` : ''}${c.title ? ` - "${c.title}"` : ''} - ${c.note}`);
  section('Fetch failures (pages kept as they are)', r.failures, (f) => `- ${f.status || 'no response'} ${f.url} ${f.error}`);
  return L.join('\n') + '\n';
}

main().catch((e) => { console.error(e); process.exit(1); });
