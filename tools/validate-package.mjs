#!/usr/bin/env node
/**
 * validate-package.mjs - static (and optionally live) checks of the Caspeco agentic web package.
 *
 * Checks
 *   - every .json in caspeco-api/agent-data parses; the 11 data files match { meta, items }; ids are unique across ALL
 *     files, follow the prefix rules (research/data-model.md), every item has sources[] and locales with a url
 *   - cross-references resolve (*_ids, related.*, parent_id, category_ids, entity_id, FAQ/article topic)
 *   - every caspeco.com URL found anywhere in agent-data exists in pages.json, has no trailing slash and no /sv/ prefix
 *   - text hygiene (no HTML entities / tags, length limits), dates, locale keys
 *   - openapi.json parses and its paths match the route folders under caspeco-api/app and ENDPOINTS in config.ts;
 *     every documented query parameter is read by its route handler (grep of the route file)
 *   - the same description text is not used by two different ids in one language (copy-paste guard)
 *   - discovery route files exist
 *   - with --base-url: fetches /llms.txt and /llms-full.txt (and /ai.txt) and checks them (no bare URLs, content type, URLs)
 *   - with --check-live: HEAD-checks external (non-caspeco.com) URLs from the data
 *   - reference copies: ai.txt, llms.txt and api-catalog.json at the package root exist, are identical to preview/, carry the
 *     DATASET.dateModified date (Updated: / modified), and with --base-url match what the server serves (documentation only, not deployed)
 *
 * Usage: node tools/validate-package.mjs [--nextjs-dir DIR] [--data-dir DIR] [--base-url http://localhost:3000]
 *                                        [--check-live] [--strict] [--quiet]
 *   --nextjs-dir defaults to caspeco-api/.
 *   --strict  treat warnings as errors.   Exit code: 0 = no errors, 1 = errors, 2 = bad usage.
 * Node 20+, ESM, no dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LANGS = ['sv', 'en', 'no', 'fr', 'frbg', 'nl'];
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SITE = 'https://www.caspeco.com';
const PAGE_TYPES = ['home', 'product', 'solution', 'industry', 'integration', 'integration-category', 'case-study', 'article', 'listing', 'support',
  'contact', 'about', 'careers', 'legal', 'agent', 'campaign', 'thank-you', 'landing', 'feature', 'other'];
const PRODUCT_CATEGORIES = ['pos', 'booking', 'staff', 'analytics', 'ai', 'hardware', 'other'];
const BASE_TOPICS = ['general', 'pricing', 'integrations', 'support', 'security', 'onboarding', 'hardware', 'payments', ...PRODUCT_CATEGORIES];
const DATA_FILES = {
  'company.json': { prefix: '', type: 'company' },
  'products.json': { prefix: 'product-', type: 'product' },
  'solutions.json': { prefix: 'solution-', type: 'solution' },
  'industries.json': { prefix: 'industry-', type: 'industry' },
  'integration-categories.json': { prefix: 'integration-category-', type: 'integration-category' },
  'integrations.json': { prefix: 'integration-', type: 'integration' },
  'case-studies.json': { prefix: 'case-', type: 'case-study' },
  'articles.json': { prefix: 'article-', type: 'article' },
  'faq.json': { prefix: 'faq-', type: 'faq' },
  'support.json': { prefix: 'support-', type: 'support' },
  'pages.json': { prefix: null, type: 'page' },
};
/** `X_ids` key -> required id prefix. */
const REF_PREFIX = { product: 'product-', solution: 'solution-', industry: 'industry-', case_study: 'case-', case: 'case-', category: 'integration-category-',
  integration: 'integration-', article: 'article-', faq: 'faq-', support: 'support-' };
const NESTED = { facts: 'fact-', offices: 'office-', leadership: 'person-', contact_channels: 'contact-' };

/* ------------------------------------------------------------------ args */
const opts = { nextjsDir: path.resolve(HERE, '../caspeco-api'), dataDir: '', baseUrl: '', checkLive: false, strict: false, quiet: false };
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) { console.error(`Missing value for ${a}`); process.exit(2); } return v; };
    if (a === '--nextjs-dir') opts.nextjsDir = path.resolve(val());
    else if (a === '--data-dir') opts.dataDir = path.resolve(val());
    else if (a === '--base-url') opts.baseUrl = val().replace(/\/+$/, '');
    else if (a === '--check-live') opts.checkLive = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n/, '').replace(/^\/\*\*?|^ \* ?/gm, '')); process.exit(0); }
    else { console.error(`Unknown argument: ${a}`); process.exit(2); }
  }
  if (!opts.dataDir) opts.dataDir = path.join(opts.nextjsDir, 'agent-data');
}

/* ------------------------------------------------------------------ reporting */
const errors = [];
const warnings = [];
const err = (area, msg) => errors.push({ area, msg });
const warn = (area, msg) => warnings.push({ area, msg });
const stats = {};

/* ------------------------------------------------------------------ helpers */
const rel = (p) => path.relative(process.cwd(), p) || p;
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch (e) { return { __error: e.message }; }
}
function* walk(o, p = '') {
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) yield* walk(o[i], `${p}[${i}]`); return; }
  if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) yield* walk(v, p ? `${p}.${k}` : k); return; }
  yield [p, o];
}
const isStr = (v) => typeof v === 'string' && v.trim() !== '';
const isUrl = (v) => typeof v === 'string' && /^https?:\/\/[^\s]+$/.test(v);
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const URL_RE = /https?:\/\/[^\s"'<>\\)\]]+/g;
const trimUrl = (u) => u.replace(/[.,;:!?]+$/, '');

/** Static check of a caspeco.com URL's form; returns problem string or ''. */
function urlForm(u) {
  let p;
  try { p = new URL(u); } catch { return 'not a valid URL'; }
  if (!/^(www\.)?caspeco\.com$/i.test(p.hostname)) return '';
  if (p.hostname.toLowerCase() !== 'www.caspeco.com') return 'host must be www.caspeco.com';
  if (p.protocol !== 'https:') return 'must be https';
  if (p.pathname !== '/' && p.pathname.endsWith('/')) return 'trailing slash';
  if (/^\/sv(\/|$)/.test(p.pathname)) return '/sv/ prefix (Swedish lives at the root)';
  return '';
}
/** Pages known to be served by the agent layer rather than listed as pages. */
function isNonPageUrl(u) {
  const p = new URL(u).pathname;
  return /^\/agent\/v1(\/|$)/.test(p) || /^\/mcp(\/|$)/.test(p) || /^\/\.well-known\//.test(p)
    || /^\/assets\//.test(p) || ['/llms.txt', '/llms-full.txt', '/ai.txt', '/openapi.json', '/api-catalog.json', '/sitemap.xml', '/robots.txt'].includes(p);
}
const normUrl = (u) => { try { const p = new URL(u); return `${p.protocol}//${p.host.toLowerCase()}${p.pathname === '/' ? '/' : p.pathname.replace(/\/+$/, '')}`; } catch { return u; } };

/* ================================================================== 1. data files */
const data = {}; // file -> parsed
const idOwner = new Map(); // id -> "file:path"
const idsByFile = {};
let pagesRows = [];

function checkData() {
  if (!exists(opts.dataDir)) { err('data', `data dir not found: ${rel(opts.dataDir)}`); return; }
  const files = fs.readdirSync(opts.dataDir).filter((f) => f.endsWith('.json')).sort();
  for (const f of files) {
    const j = readJson(path.join(opts.dataDir, f));
    if (j.__error) { err('data', `${f}: invalid JSON: ${j.__error}`); continue; }
    data[f] = j;
  }
  stats.jsonFiles = files.length;
  for (const f of Object.keys(DATA_FILES)) if (!files.includes(f)) err('data', `${f} is missing from ${rel(opts.dataDir)}`);
  for (const f of files) if (f !== 'openapi.json' && !DATA_FILES[f]) warn('data', `${f}: not a known data file (parsed only)`);

  for (const [f, spec] of Object.entries(DATA_FILES)) {
    const j = data[f];
    if (!j) continue;
    // shape
    if (!j.meta || typeof j.meta !== 'object' || Array.isArray(j.meta)) { err(f, 'missing "meta" object'); } else {
      if (!isStr(j.meta.version)) err(f, 'meta.version missing');
      if (!isStr(j.meta.generated_at) || Number.isNaN(Date.parse(j.meta.generated_at))) err(f, 'meta.generated_at missing or not an ISO date');
      if (!Array.isArray(j.meta.sources)) err(f, 'meta.sources must be an array');
      else for (const s of j.meta.sources) if (!isUrl(s)) err(f, `meta.sources has a non-URL entry: ${JSON.stringify(s)}`);
    }
    if (!Array.isArray(j.items)) { err(f, '"items" must be an array'); continue; }
    stats[f] = j.items.length;
    if (f === 'company.json' && j.items.length !== 1) err(f, `must contain exactly 1 item (has ${j.items.length})`);
    if (spec.type === 'page') { checkPages(j.items); continue; }
    idsByFile[f] = new Set();
    j.items.forEach((it, i) => checkEntity(f, spec, it, i));
  }
}

function registerId(f, where, id) {
  if (!isStr(id)) { err(f, `${where}: id missing`); return false; }
  if (!ID_RE.test(id)) err(f, `${where}: id "${id}" is not lower-case kebab-case ASCII`);
  if (id.length > 120) err(f, `${where}: id "${id}" is longer than 120 characters`);
  if (idOwner.has(id)) err(f, `${where}: duplicate id "${id}" (also ${idOwner.get(id)})`);
  else idOwner.set(id, `${f}:${where}`);
  return true;
}

function checkEntity(f, spec, it, i) {
  const where = `items[${i}]${it && it.id ? ` (${it.id})` : ''}`;
  if (!it || typeof it !== 'object') { err(f, `${where}: not an object`); return; }
  if (registerId(f, where, it.id)) {
    idsByFile[f].add(it.id);
    if (spec.type === 'company') { if (it.id !== 'caspeco') err(f, `${where}: company id must be "caspeco"`); }
    else {
      if (!it.id.startsWith(spec.prefix)) err(f, `${where}: id must start with "${spec.prefix}"`);
      // integration- must not swallow integration-category-
      if (spec.type === 'integration' && it.id.startsWith('integration-category-')) err(f, `${where}: "integration-category-" ids belong in integration-categories.json`);
      if (spec.type !== 'integration-category' && spec.type !== 'integration') { /* prefix check above is enough */ }
    }
  }
  // sources
  if (!Array.isArray(it.sources) || it.sources.length === 0) err(f, `${where}: sources[] missing or empty`);
  else for (const s of it.sources) if (!isUrl(s)) err(f, `${where}: sources[] has a non-URL entry ${JSON.stringify(s)}`);
  // locales
  if (!it.locales || typeof it.locales !== 'object' || Array.isArray(it.locales) || Object.keys(it.locales).length === 0) {
    err(f, `${where}: locales missing or empty`);
  } else {
    for (const [l, loc] of Object.entries(it.locales)) {
      if (!LANGS.includes(l)) { err(f, `${where}: unknown locale key "${l}"`); continue; }
      if (!loc || typeof loc !== 'object') { err(f, `${where}.locales.${l}: not an object`); continue; }
      const key = spec.type === 'faq' ? 'source_url' : 'url';
      if (spec.type !== 'company') {
        if (!isUrl(loc[key])) err(f, `${where}.locales.${l}: "${key}" missing or not an absolute URL`);
      }
      for (const k of Object.keys(loc)) if (k in it && k !== 'locales') err(f, `${where}.locales.${l}: key "${k}" overlaps a root key`);
      if (spec.type === 'faq') { if (!isStr(loc.q)) err(f, `${where}.locales.${l}: q missing`); if (!isStr(loc.a)) err(f, `${where}.locales.${l}: a missing`); }
      else if (['product', 'solution', 'industry', 'integration', 'integration-category', 'support'].includes(spec.type)) { if (!isStr(loc.name)) err(f, `${where}.locales.${l}: name missing`); }
      else if (['case-study', 'article'].includes(spec.type)) { if (!isStr(loc.title)) err(f, `${where}.locales.${l}: title missing`); }
      if (spec.type === 'article') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(loc.date || '')) err(f, `${where}.locales.${l}: date must be YYYY-MM-DD`);
        if (!['published', 'lastmod'].includes(loc.date_kind)) err(f, `${where}.locales.${l}: date_kind must be "published" or "lastmod"`);
      }
      if (typeof loc.summary === 'string' && loc.summary.length > 300) warn(f, `${where}.locales.${l}: summary is ${loc.summary.length} chars (max 300)`);
      if (typeof loc.description === 'string' && loc.description.length > 2000) warn(f, `${where}.locales.${l}: description is ${loc.description.length} chars (max 2000)`);
    }
  }
  if (spec.type === 'faq' && !isStr(it.topic)) err(f, `${where}: topic missing`);
  // nested objects (company)
  for (const [key, prefix] of Object.entries(NESTED)) {
    if (spec.type !== 'company' || it[key] === undefined) continue;
    if (!Array.isArray(it[key])) { err(f, `${where}.${key}: must be an array`); continue; }
    it[key].forEach((n, j) => {
      const w = `${where}.${key}[${j}]`;
      if (!n || typeof n !== 'object') { err(f, `${w}: not an object`); return; }
      if (registerId(f, w, n.id) && !n.id.startsWith(prefix)) err(f, `${w}: id must start with "${prefix}"`);
      if (!isUrl(n.source)) err(f, `${w}: source URL missing`);
    });
  }
  if (spec.type === 'company') {
    if (it.hq && !isUrl(it.hq.source)) warn(f, `${where}.hq: source missing`);
    for (const k of ['markets', 'socials']) if (!Array.isArray(it[k])) err(f, `${where}.${k}: must be an array`);
  }
  // text hygiene
  for (const [p, v] of walk(it)) {
    if (typeof v !== 'string' || /^https?:\/\//.test(v)) continue;
    if (/&(#\d+|#x[0-9a-f]+|[a-z]{2,8});/i.test(v)) err(f, `${where}.${p}: HTML entity left in text: ${JSON.stringify(v.slice(0, 80))}`);
    else if (/<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(v)) warn(f, `${where}.${p}: HTML tag in text: ${JSON.stringify(v.slice(0, 80))}`);
    if (v !== v.trim()) warn(f, `${where}.${p}: leading/trailing whitespace`);
    if (/�|Ã[\u0080-¿]/.test(v)) err(f, `${where}.${p}: broken UTF-8 (mojibake) ${JSON.stringify(v.slice(0, 60))}`);
  }
}

function checkPages(rows) {
  pagesRows = rows;
  const seen = new Set();
  rows.forEach((r, i) => {
    const where = `items[${i}]`;
    if (!r || typeof r !== 'object') { err('pages.json', `${where}: not an object`); return; }
    if (!isUrl(r.url)) { err('pages.json', `${where}: url missing`); return; }
    const w = `${where} (${r.url})`;
    if (seen.has(r.url)) err('pages.json', `${w}: duplicate url`); seen.add(r.url);
    const form = urlForm(r.url);
    if (form) err('pages.json', `${w}: ${form}`);
    if (!LANGS.includes(r.lang)) err('pages.json', `${w}: lang "${r.lang}" invalid`);
    else {
      const m = /^\/(en|no|fr|frbg|nl)(\/|$)/.exec(new URL(r.url).pathname);
      const expect = m ? m[1] : 'sv';
      if (expect !== r.lang) err('pages.json', `${w}: lang "${r.lang}" does not match URL prefix ("${expect}")`);
    }
    if (!PAGE_TYPES.includes(r.type)) err('pages.json', `${w}: type "${r.type}" is not a PageType`);
    if (typeof r.title !== 'string') err('pages.json', `${w}: title must be a string`);
    if (!isStr(r.group_id) || !ID_RE.test(r.group_id)) err('pages.json', `${w}: group_id missing or not kebab-case`);
    if (r.lastmod && !/^\d{4}-\d{2}-\d{2}$/.test(r.lastmod)) err('pages.json', `${w}: lastmod must be YYYY-MM-DD`);
    if (r.excluded && !r.excluded_reason) warn('pages.json', `${w}: excluded without excluded_reason`);
  });
  const urls = new Set(rows.map((r) => r.url));
  for (const l of LANGS) {
    const u = `${SITE}${l === 'sv' ? '' : `/${l}`}/agent`;
    if (!urls.has(u)) warn('pages.json', `agent page missing: ${u}`);
  }
}

/* ================================================================== 2. cross references */
/** Warn when two different ids in one file share the same description text in one language (copy-paste errors). */
function checkDuplicateDescriptions() {
  for (const [f, spec] of Object.entries(DATA_FILES)) {
    const j = data[f];
    if (!j || !Array.isArray(j.items) || spec.type === 'page') continue;
    const seen = new Map(); // lang|text -> id
    for (const it of j.items) {
      for (const [l, loc] of Object.entries(it?.locales || {})) {
        const text = typeof loc?.description === 'string' ? loc.description.trim() : '';
        if (text.length < 20) continue;
        const k = `${l}|${text}`;
        const other = seen.get(k);
        if (other && other !== it.id) warn(f, `${it.id} and ${other} have the same ${l} description: "${text.slice(0, 80)}${text.length > 80 ? '...' : ''}"`);
        else seen.set(k, it.id);
      }
    }
  }
}

function checkRefs() {
  checkDuplicateDescriptions();
  const has = (id) => idOwner.has(id);
  const faqTopics = new Set(BASE_TOPICS);
  for (const a of data['articles.json']?.items || []) for (const t of a.topics || []) faqTopics.add(t);
  // FAQ topics may also be a product / solution / industry id (research/extracted/ids-products-industries.md)
  for (const id of idOwner.keys()) if (/^(product|solution|industry)-/.test(id)) faqTopics.add(id);
  const checkRef = (f, where, id, prefix) => {
    if (typeof id !== 'string') { err(f, `${where}: reference is not a string`); return; }
    if (!has(id)) err(f, `${where}: unresolved reference "${id}"`);
    else if (prefix && !(prefix === 'case-' ? id.startsWith('case-') : id.startsWith(prefix))) err(f, `${where}: "${id}" has the wrong type (expected ${prefix}*)`);
  };
  const visit = (f, itemWhere, obj, p) => {
    if (Array.isArray(obj)) { obj.forEach((v, i) => visit(f, itemWhere, v, `${p}[${i}]`)); return; }
    if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'locales') continue;
      const m = /^(.+)_ids$/.exec(k);
      if (m) {
        const prefix = REF_PREFIX[m[1]];
        if (!prefix) warn(f, `${itemWhere}.${p}${k}: unknown reference key`);
        if (!Array.isArray(v)) err(f, `${itemWhere}.${p}${k}: must be an array of ids`);
        else v.forEach((id, i) => checkRef(f, `${itemWhere}.${p}${k}[${i}]`, id, prefix));
      } else if (k === 'parent_id' || k === 'entity_id') {
        if (v != null) checkRef(f, `${itemWhere}.${p}${k}`, v, '');
      } else if (v && typeof v === 'object') visit(f, itemWhere, v, `${p}${k}.`);
    }
  };
  for (const [f, spec] of Object.entries(DATA_FILES)) {
    const items = data[f]?.items;
    if (!Array.isArray(items) || spec.type === 'page') continue;
    items.forEach((it, i) => {
      if (!it || typeof it !== 'object') return;
      const where = `items[${i}] (${it.id})`;
      visit(f, where, it, '');
      if (spec.type === 'faq' && isStr(it.topic)) {
        if (!ID_RE.test(it.topic)) err(f, `${where}: topic "${it.topic}" is not kebab-case`);
        else if (!faqTopics.has(it.topic)) warn(f, `${where}: topic "${it.topic}" is not a known topic (${[...faqTopics].join(', ')})`);
      }
      if (spec.type === 'article' && it.topics !== undefined && !(Array.isArray(it.topics) && it.topics.every((t) => isStr(t) && ID_RE.test(t)))) err(f, `${where}: topics must be kebab-case strings`);
      if (spec.type === 'product' && it.category !== undefined && !PRODUCT_CATEGORIES.includes(it.category)) err(f, `${where}: category "${it.category}" is not a ProductCategory`);
    });
  }
  // pages: entity_id / group_id relation
  for (const r of pagesRows) {
    if (r.entity_id && !has(r.entity_id)) err('pages.json', `${r.url}: entity_id "${r.entity_id}" does not exist`);
    if (r.entity_id && r.group_id !== r.entity_id) warn('pages.json', `${r.url}: group_id "${r.group_id}" differs from entity_id "${r.entity_id}"`);
  }
  // entity locale URLs should be known pages
  const pageUrls = new Set(pagesRows.map((r) => normUrl(r.url)));
  stats.pageRows = pagesRows.length;
  return pageUrls;
}

/* ================================================================== 3. URLs */
function checkUrls(pageUrls) {
  const removed = new Set(pagesRows.filter((r) => r.removed).map((r) => normUrl(r.url)));
  const excluded = new Set(pagesRows.filter((r) => r.excluded).map((r) => normUrl(r.url)));
  const external = new Set();
  let caspecoCount = 0;
  const missing = new Map();
  for (const [f, spec] of Object.entries(DATA_FILES)) {
    const j = data[f];
    if (!j || spec.type === 'page') continue;
    for (const [p, v] of walk(j)) {
      if (typeof v !== 'string') continue;
      for (const m of v.matchAll(URL_RE)) {
        const u = trimUrl(m[0]);
        let host;
        try { host = new URL(u).hostname.toLowerCase(); } catch { err(f, `${p}: malformed URL ${u}`); continue; }
        if (host === 'caspeco.com' || host === 'www.caspeco.com') {
          caspecoCount++;
          const form = urlForm(u);
          if (form) err(f, `${p}: ${u} - ${form}`);
          if (isNonPageUrl(u)) continue;
          const n = normUrl(u.split('#')[0].split('?')[0]);
          if (!pageUrls.has(n)) { const k = n; if (!missing.has(k)) missing.set(k, `${f} ${p}`); }
          else if (removed.has(n)) warn(f, `${p}: ${u} is marked removed in pages.json`);
          else if (excluded.has(n)) warn(f, `${p}: ${u} points at an excluded page`);
        } else external.add(u);
      }
    }
  }
  for (const [u, where] of missing) err('urls', `${u} is not in pages.json (first seen: ${where})`);
  stats.caspecoUrls = caspecoCount;
  stats.externalUrls = external.size;
  return external;
}

/* ================================================================== 4. OpenAPI vs routes */
function listRoutes(dir, base = '') {
  const out = [];
  if (!exists(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...listRoutes(path.join(dir, e.name), `${base}/${e.name}`));
    else if (/^route\.(ts|js|mjs|tsx)$/.test(e.name)) out.push(base || '/');
  }
  return out;
}
function readRoute(routeRoot, r) {
  for (const ext of ['ts', 'js', 'mjs', 'tsx']) {
    const f = path.join(routeRoot, ...r.split('/').filter(Boolean), `route.${ext}`);
    if (exists(f)) return fs.readFileSync(f, 'utf8');
  }
  return '';
}

/** Query parameter names a piece of route source reads: sp.get('x'), parseXParam(sp, 'x'), helper(sp) wrappers, parseLangParam. */
function paramsRead(text, fileText) {
  const names = new Set();
  for (const m of text.matchAll(/(?:\.get(?:All)?|Param)\(\s*(?:[a-zA-Z_]+\s*,\s*)?'([a-zA-Z_]+)'/g)) names.add(m[1]);
  if (/parseLangParam\(/.test(text)) names.add('lang');
  // one-line helpers like: const iu = (sp: URLSearchParams) => parseBoolParam(sp, 'include_untranslated');
  for (const m of fileText.matchAll(/const\s+([a-zA-Z_]+)\s*=\s*\([a-z]+:\s*URLSearchParams\)\s*=>[^;\n]*'([a-zA-Z_]+)'/g)) {
    if (new RegExp(`\\b${m[1]}\\(`).test(text)) names.add(m[2]);
  }
  return names;
}

/** Handler source for one OpenAPI path: the static route file, or the matching ROUTES entry of [resource]. */
function handlerSource(routeRoot, apiPath) {
  const segs = apiPath.split('/').filter(Boolean); // agent, v1, x.json | agent, v1, coll, {id}.json
  const stat = readRoute(routeRoot, '/' + segs.join('/'));
  if (stat) return { text: stat, file: stat, where: `app/${segs.join('/')}/route.ts` };
  if (segs.length === 4) {
    const file = readRoute(routeRoot, '/agent/v1/[resource]/[id]');
    return { text: file, file, where: 'app/agent/v1/[resource]/[id]/route.ts' };
  }
  const file = readRoute(routeRoot, '/agent/v1/[resource]');
  if (!file) return null;
  const stem = segs[2].replace(/\.json$/, '');
  const lines = file.split('\n');
  const keyRe = /^ {2}'?([a-z-]+)'?:\s*\(/;
  const start = lines.findIndex((l) => keyRe.exec(l)?.[1] === stem);
  if (start < 0) return { text: '', file, where: `app/agent/v1/[resource]/route.ts (no ROUTES entry '${stem}')` };
  let end = lines.findIndex((l, i) => i > start && (keyRe.test(l) || /^\};/.test(l)));
  if (end < 0) end = lines.length;
  // lang is parsed once in the shared GET handler for every ROUTES entry
  const shared = /parseLangParam\(/.test(file) ? 'parseLangParam(' : '';
  return { text: lines.slice(start, end).join('\n') + shared, file, where: `app/agent/v1/[resource]/route.ts ROUTES['${stem}']` };
}

function checkOpenApiParams(o, routeRoot) {
  const resolve = (x) => (x && x.$ref ? x.$ref.split('/').slice(1).reduce((a, k) => a?.[k], o) : x);
  let checked = 0;
  for (const [p, item] of Object.entries(o.paths)) {
    if (!p.startsWith('/agent/v1/')) continue;
    const op = item.get;
    if (!op) continue;
    const query = [...(item.parameters || []), ...(op.parameters || [])].map(resolve).filter((x) => x && x.in === 'query').map((x) => x.name);
    if (!query.length) continue;
    const h = handlerSource(routeRoot, p);
    if (!h || !h.file) { err('openapi', `GET ${p}: no route handler found to check parameters against`); continue; }
    const read = paramsRead(h.text, h.file);
    for (const name of query) {
      checked++;
      if (!read.has(name)) err('openapi', `GET ${p}: documents query parameter '${name}' but ${h.where} never reads it`);
    }
  }
  stats.openapiParams = checked;
}

function checkOpenApi() {
  const f = path.join(opts.dataDir, 'openapi.json');
  if (!exists(f)) { err('openapi', 'agent-data/openapi.json missing'); return; }
  const o = data['openapi.json'];
  if (!o) return; // parse error already reported
  if (!/^3\.1\./.test(o.openapi || '')) err('openapi', `openapi version should be 3.1.x (is ${o.openapi})`);
  if (!o.info?.title || !o.info?.version) err('openapi', 'info.title / info.version missing');
  if (!o.paths || typeof o.paths !== 'object') { err('openapi', 'paths missing'); return; }
  const paths = Object.keys(o.paths);
  stats.openapiPaths = paths.length;
  const opIds = new Map();
  for (const [p, item] of Object.entries(o.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (!['get', 'post', 'put', 'delete', 'patch', 'options', 'head'].includes(method)) continue;
      if (op.operationId) { if (opIds.has(op.operationId)) err('openapi', `duplicate operationId ${op.operationId} (${p} ${method})`); opIds.set(op.operationId, 1); }
      else warn('openapi', `${method.toUpperCase()} ${p}: no operationId`);
      if (!op.responses) err('openapi', `${method.toUpperCase()} ${p}: no responses`);
    }
  }
  const demo = o.paths['/agent/v1/demo-request.json'];
  if (demo && !demo.post) err('openapi', '/agent/v1/demo-request.json must define POST');

  // route folders
  const routeRoot = path.join(opts.nextjsDir, 'app');
  const routes = listRoutes(routeRoot).filter((r) => r.startsWith('/agent/v1'));
  if (!routes.length) { err('openapi', `no route folders found under ${rel(path.join(routeRoot, 'agent/v1'))}`); return; }
  const cfg = exists(path.join(opts.nextjsDir, 'lib/agent/config.ts')) ? fs.readFileSync(path.join(opts.nextjsDir, 'lib/agent/config.ts'), 'utf8') : '';
  const block = (name) => { const m = new RegExp(`export const ${name}[^=]*=\\s*(\\{[\\s\\S]*?\\}|\\[[\\s\\S]*?\\])\\s*(as const)?;`).exec(cfg); return m ? m[1] : ''; };
  const endpointStems = new Set([...block('ENDPOINTS').matchAll(/:\s*'([a-z-]+)'/g)].map((m) => m[1]));
  const itemStems = new Set([...block('ITEM_ENDPOINTS').matchAll(/'([a-z-]+)'/g)].map((m) => m[1]));
  if (!endpointStems.size) warn('openapi', 'could not read ENDPOINTS from lib/agent/config.ts; endpoint cross-check limited');

  const segs = (p) => p.split('/').filter(Boolean);
  const matches = (routeP, apiP) => {
    const r = segs(routeP), a = segs(apiP);
    if (r.length !== a.length) return false;
    return r.every((s, i) => (s.startsWith('[') ? true : s === a[i]));
  };
  for (const p of paths) {
    if (!p.startsWith('/agent/v1/')) continue;
    const routeHit = routes.find((r) => matches(r, p));
    if (!routeHit) { err('openapi', `${p}: no matching route folder under app/agent/v1`); continue; }
    const last = segs(p).pop() || '';
    if (!last.endsWith('.json')) err('openapi', `${p}: path must end in .json`);
    const stem = last.replace(/\.json$/, '');
    if (p.includes('{')) {
      const coll = segs(p)[2];
      if (itemStems.size && !itemStems.has(coll)) err('openapi', `${p}: "${coll}" is not an ITEM_ENDPOINTS collection`);
      if (!/^\/agent\/v1\/[a-z-]+\/\{id\}\.json$/.test(p)) err('openapi', `${p}: item path should be /agent/v1/{collection}/{id}.json`);
    } else if (endpointStems.size && !endpointStems.has(stem)) err('openapi', `${p}: "${stem}" is not an ENDPOINTS stem in config.ts`);
  }
  for (const stem of endpointStems) {
    if (!o.paths[`/agent/v1/${stem}.json`]) err('openapi', `ENDPOINTS has "${stem}" but openapi.json has no /agent/v1/${stem}.json`);
  }
  for (const stem of itemStems) if (!o.paths[`/agent/v1/${stem}/{id}.json`]) err('openapi', `ITEM_ENDPOINTS has "${stem}" but openapi.json has no /agent/v1/${stem}/{id}.json`);
  // static route folders (non-dynamic last segment) must be documented
  for (const r of routes) {
    if (r.includes('[')) continue;
    if (o.paths[r]) continue;
    // Redirect-only routes (e.g. /agent/v1 -> /agent/v1/index.json) are not API operations.
    const src = readRoute(routeRoot, r);
    if (/status:\s*30[1278]\b/.test(src) && !/jsonResponse\(/.test(src)) continue;
    err('openapi', `route folder ${r} has no OpenAPI path`);
  }
  checkOpenApiParams(o, routeRoot);
  // discovery routes
  const need = ['llms.txt', 'llms-full.txt', 'ai.txt', 'openapi.json', 'api-catalog.json', '.well-known/api-catalog', '.well-known/ard.json', '.well-known/mcp/server-card.json', 'mcp', '[lang]/agent'];
  const allRoutes = listRoutes(routeRoot);
  const hasPage = (d) => exists(path.join(routeRoot, d, 'page.tsx'));
  for (const n of need) {
    const ok = allRoutes.includes(`/${n}`) || (n === '[lang]/agent' && hasPage(n));
    if (!ok) err('routes', `missing route folder app/${n}`);
  }
}

/* ================================================================== 5. llms text (live) */
async function get(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': 'Caspeco-Package-Validator/1.0', ...(init.headers || {}) }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
  return res;
}
function bareUrls(text) {
  let t = text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`\n]*`/g, ' ');
  t = t.replace(/\[[^\]]*\]\([^)\s]*(?:\s+"[^"]*")?\)/g, ' ');
  return [...t.matchAll(/https?:\/\/[^\s<>"']+/g)].map((m) => trimUrl(m[0]));
}
async function checkLlms(pageUrls) {
  for (const p of ['/llms.txt', '/llms-full.txt', '/ai.txt']) {
    let res, body;
    try { res = await get(opts.baseUrl + p); body = await res.text(); } catch (e) { err('llms', `${p}: fetch failed: ${e.message}`); continue; }
    if (res.status !== 200) { err('llms', `${p}: HTTP ${res.status}`); continue; }
    const ct = res.headers.get('content-type') || '';
    if (!/^text\/plain/i.test(ct) || !/charset=utf-8/i.test(ct)) err('llms', `${p}: content-type should be text/plain; charset=utf-8 (is "${ct}")`);
    if (body.length < 200) err('llms', `${p}: suspiciously short (${body.length} chars)`);
    if (/�|Ã[\u0080-¿]/.test(body)) err('llms', `${p}: encoding problem (mojibake)`);
    stats[`${p}Bytes`] = body.length;
    if (p === '/ai.txt') { if (!/allow-training:\s*no/i.test(body)) warn('llms', '/ai.txt: no "Allow-Training: no" line found'); continue; }
    const bare = bareUrls(body);
    if (bare.length) err('llms', `${p}: ${bare.length} bare URL(s) (use [text](url)): ${bare.slice(0, 3).join(', ')}${bare.length > 3 ? ', ...' : ''}`);
    const all = [...body.matchAll(/https?:\/\/[^\s<>"')\]]+/g)].map((m) => trimUrl(m[0]));
    let bad = 0;
    for (const u of new Set(all)) {
      let host; try { host = new URL(u).hostname; } catch { continue; }
      if (host !== 'www.caspeco.com' && host !== 'caspeco.com') continue;
      const form = urlForm(u);
      if (form) { err('llms', `${p}: ${u} - ${form}`); bad++; continue; }
      if (isNonPageUrl(u)) continue;
      if (pageUrls.size && !pageUrls.has(normUrl(u.split('#')[0].split('?')[0]))) { err('llms', `${p}: ${u} is not in pages.json`); bad++; }
      if (bad > 15) break;
    }
  }
}

/* ================================================================== 6. live HEAD checks */
async function checkLive(urls) {
  const list = [...urls];
  stats.liveChecked = list.length;
  let idx = 0;
  const worker = async () => {
    while (idx < list.length) {
      const u = list[idx++];
      try {
        let res = await get(u, { method: 'HEAD' });
        if ([403, 405, 501].includes(res.status)) res = await get(u, { method: 'GET' });
        if ([404, 410].includes(res.status)) err('live', `${res.status} ${u}`);
        else if (res.status >= 400) warn('live', `HTTP ${res.status} ${u}`);
        else if (res.status >= 300) { const loc = res.headers.get('location') || ''; warn('live', `redirect ${res.status} ${u} -> ${loc}`); }
        try { await res.body?.cancel(); } catch { /* ignore */ }
      } catch (e) { warn('live', `unreachable ${u}: ${e.cause?.code || e.message}`); }
      await new Promise((r) => setTimeout(r, 150));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

/* ================================================================== 7. static ard.json copy */
async function checkStaticArd() {
  const file = path.resolve(HERE, '../static/.well-known/ard.json');
  if (!exists(file)) return;
  stats.staticArd = 'checked';
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { err('static-ard', `${rel(file)}: invalid JSON (${e.message})`); return; }
  if (!Array.isArray(doc.entries) || !doc.entries.length) { err('static-ard', `${rel(file)}: "entries" must be a non-empty array`); return; }
  const cfgFile = path.join(opts.nextjsDir, 'lib/agent/config.ts');
  const cfg = exists(cfgFile) ? fs.readFileSync(cfgFile, 'utf8') : '';
  const date = (/dateModified:\s*'([0-9-]{10})'/.exec(cfg) || [])[1];
  doc.entries.forEach((e, i) => {
    const where = `entries[${i}]`;
    if (typeof e.identifier !== 'string' || !e.identifier.startsWith('urn:air:www.caspeco.com:')) err('static-ard', `${where}: identifier must start with urn:air:www.caspeco.com:`);
    if (!e.displayName || !e.type) err('static-ard', `${where}: displayName and type are required`);
    if (('url' in e) === ('data' in e)) err('static-ard', `${where}: exactly one of url or data is required`);
    if (date && e.updatedAt && !String(e.updatedAt).startsWith(date)) warn('static-ard', `${where}: updatedAt ${e.updatedAt} is not DATASET.dateModified ${date}; regenerate the static copy`);
  });
  if (opts.baseUrl) {
    try {
      const res = await get(new URL('/.well-known/ard.json', opts.baseUrl).href);
      const served = await res.json();
      if (JSON.stringify(served) !== JSON.stringify(doc)) warn('static-ard', `${rel(file)} differs from the served /.well-known/ard.json; regenerate the static copy`);
    } catch (e) { warn('static-ard', `could not fetch /.well-known/ard.json from ${opts.baseUrl}: ${e.message}`); }
  }
}

/* ================================================================== 8. root reference copies */
/** JSON with object keys sorted recursively, for order-insensitive comparison. */
function canonJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
async function checkReferenceCopies() {
  const root = path.resolve(HERE, '..');
  const cfgFile = path.join(opts.nextjsDir, 'lib/agent/config.ts');
  const cfg = exists(cfgFile) ? fs.readFileSync(cfgFile, 'utf8') : '';
  const date = (/dateModified:\s*'([0-9-]{10})'/.exec(cfg) || [])[1];
  // Only meaningful inside the delivered package; skip when the tools are copied into Caspeco's repo.
  if (!exists(path.join(root, 'preview'))) { stats.referenceCopies = null; return; }
  stats.referenceCopies = 0;
  for (const name of ['ai.txt', 'llms.txt', 'api-catalog.json']) {
    const file = path.join(root, name);
    if (!exists(file)) { warn('reference', `${name}: reference copy missing from the package root`); continue; }
    stats.referenceCopies++;
    const bytes = fs.readFileSync(file);
    const isJson = name.endsWith('.json');
    const previewFile = path.join(root, 'preview', name);
    if (exists(previewFile) && !bytes.equals(fs.readFileSync(previewFile))) warn('reference', `${name}: differs from preview/${name}; refresh the reference copy`);
    let parsed;
    if (isJson) {
      try { parsed = JSON.parse(bytes.toString('utf8').replace(/^﻿/, '')); } catch (e) { err('reference', `${name}: invalid JSON (${e.message})`); }
    }
    if (date) {
      if (name === 'ai.txt') {
        const m = /^Updated:\s*(\S+)/m.exec(bytes.toString('utf8'));
        if (m && m[1] !== date) warn('reference', `${name}: Updated ${m[1]} is not DATASET.dateModified ${date}; regenerate the reference copy`);
      } else if (parsed && typeof parsed.modified === 'string' && parsed.modified !== date) {
        warn('reference', `${name}: modified ${parsed.modified} is not DATASET.dateModified ${date}; regenerate the reference copy`);
      }
    }
    if (opts.baseUrl) {
      try {
        const res = await get(new URL(`/${name}`, opts.baseUrl).href);
        if (res.status !== 200) { warn('reference', `could not fetch /${name} from ${opts.baseUrl}: HTTP ${res.status}`); continue; }
        if (isJson) {
          const served = await res.json();
          if (parsed && canonJson(served) !== canonJson(parsed)) warn('reference', `${name} differs from the served /${name}; refresh the reference copy`);
        } else if (!bytes.equals(Buffer.from(await res.arrayBuffer()))) warn('reference', `${name} differs from the served /${name}; refresh the reference copy`);
      } catch (e) { warn('reference', `could not fetch /${name} from ${opts.baseUrl}: ${e.message}`); }
    }
  }
}

/* ================================================================== main */
checkData();
const pageUrls = checkRefs() || new Set();
const external = checkUrls(pageUrls);
checkOpenApi();
if (opts.baseUrl) await checkLlms(pageUrls);
if (opts.checkLive) await checkLive(external);
await checkStaticArd();
await checkReferenceCopies();

const out = [];
const group = (list) => { const g = {}; for (const x of list) (g[x.area] ||= []).push(x.msg); return g; };
if (!opts.quiet || errors.length) {
  for (const [label, list, tag] of [['ERRORS', errors, 'ERROR'], ['WARNINGS', warnings, 'WARN']]) {
    if (!list.length) continue;
    out.push(`\n${label} (${list.length})`);
    const g = group(list);
    for (const [area, msgs] of Object.entries(g)) {
      out.push(`  ${area} (${msgs.length})`);
      for (const m of msgs.slice(0, 40)) out.push(`    ${tag}: ${m}`);
      if (msgs.length > 40) out.push(`    ... and ${msgs.length - 40} more`);
    }
  }
}
out.push('\nSUMMARY');
out.push(`  data dir:      ${rel(opts.dataDir)}`);
out.push(`  json files:    ${stats.jsonFiles ?? 0}   items: ${Object.entries(DATA_FILES).map(([f]) => `${f.replace('.json', '')}=${stats[f] ?? '-'}`).join(' ')}`);
out.push(`  ids:           ${idOwner.size} registered`);
out.push(`  caspeco URLs:  ${stats.caspecoUrls ?? 0} checked against ${stats.pageRows ?? 0} pages.json rows; ${stats.externalUrls ?? 0} external URLs${opts.checkLive ? ` (${stats.liveChecked} HEAD-checked)` : ' (use --check-live)'}`);
out.push(`  openapi:       ${stats.openapiPaths ?? 0} paths, ${stats.openapiParams ?? 0} query parameters matched to handlers`);
out.push(`  static ard:    ${stats.staticArd ? 'static/.well-known/ard.json checked' + (opts.baseUrl ? ' and compared with the served copy' : '') : 'no static copy found'}`);
out.push(`  reference:     ${stats.referenceCopies === null ? 'skipped (not run from the package: no preview/ folder)' : `${stats.referenceCopies ?? 0} root copies checked against preview/${opts.baseUrl ? ' and served output' : ''}`}`);
out.push(`  llms (live):   ${opts.baseUrl ? `checked against ${opts.baseUrl}` : 'skipped (give --base-url http://localhost:3000)'}`);
const failed = errors.length > 0 || (opts.strict && warnings.length > 0);
out.push(`  result:        ${failed ? 'FAIL' : 'PASS'} - ${errors.length} error(s), ${warnings.length} warning(s)${opts.strict ? ' (strict)' : ''}`);
console.log(out.join('\n'));
process.exit(failed ? 1 : 0);
