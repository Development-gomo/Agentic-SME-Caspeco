#!/usr/bin/env node
/**
 * export-site-jsonld.mjs - export the site-wide JSON-LD (Organization + WebSite) from the running agent pages.
 *
 * The agent pages are the single source of truth for these two nodes (lib/agent/site-jsonld.ts builds them from
 * agent-data/company.json). The main site (www.caspeco.com) embeds the same nodes on its own pages (patch 10 in
 * docs/CHANGES-TO-EXISTING-CODE.md) from the generated file caspeco-site/site-jsonld.json, so it needs no copy of the
 * agent code. Re-run this tool whenever agent-data/company.json changes, then commit the file.
 *
 * Usage: node tools/export-site-jsonld.mjs --base-url http://localhost:3000 [--out ../caspeco-site/site-jsonld.json]
 *   --base-url  required. Origin of a running agent app (or of www.caspeco.com once it proxies the agent paths).
 *   --out       output file; default ../caspeco-site/site-jsonld.json relative to this tool.
 *
 * Output shape (no timestamp, so re-running on unchanged data rewrites an identical file):
 *   { "generatedFrom": "...", "languages": { "sv": { "organization": {...}, "website": {...} }, "en": {...}, ... } }
 * `organization` and `website` are the nodes exactly as emitted in the page's JSON-LD (@graph members, with @id).
 * validate-package.mjs --base-url deep-equals this file against the live pages (same extraction code).
 * Node 20+, ESM, no dependencies. Pretty JSON, LF, trailing newline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LANGS = ['sv', 'en', 'no', 'fr', 'frbg', 'nl'];
const pagePath = (l) => (l === 'sv' ? '/agent' : `/${l}/agent`);

const opts = { baseUrl: '', out: path.resolve(HERE, '../caspeco-site/site-jsonld.json') };
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) { console.error(`Missing value for ${a}`); process.exit(2); } return v; };
    if (a === '--base-url') opts.baseUrl = val().replace(/\/+$/, '');
    else if (a === '--out') opts.out = path.resolve(val());
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n/, '').replace(/^\/\*\*?|^ \* ?/gm, '')); process.exit(0); }
    else { console.error(`Unknown argument: ${a}`); process.exit(2); }
  }
  if (!opts.baseUrl) { console.error('--base-url is required, e.g. --base-url http://localhost:3000'); process.exit(2); }
}

/** Organization and WebSite nodes of a page's JSON-LD blocks (handles @graph arrays and single nodes). Keep identical to validate-package.mjs. */
function extractSiteNodes(html) {
  const found = { organization: undefined, website: undefined };
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let doc;
    try { doc = JSON.parse(m[1]); } catch { continue; }
    const nodes = Array.isArray(doc) ? doc : Array.isArray(doc?.['@graph']) ? doc['@graph'] : [doc];
    for (const n of nodes) {
      if (!n || typeof n !== 'object') continue;
      const types = [].concat(n['@type'] ?? []);
      if (types.includes('Organization') && !found.organization) found.organization = n;
      if (types.includes('WebSite') && !found.website) found.website = n;
    }
  }
  return found;
}

async function main() {
  const languages = {};
  let failed = false;
  for (const l of LANGS) {
    const url = opts.baseUrl + pagePath(l);
    let res, html;
    try { res = await fetch(url, { headers: { 'User-Agent': 'Caspeco-SiteJsonLd-Export/1.0' }, redirect: 'manual', signal: AbortSignal.timeout(30000) }); html = await res.text(); }
    catch (e) { console.error(`${url}: fetch failed: ${e.cause?.code || e.message}`); failed = true; continue; }
    if (res.status !== 200) { console.error(`${url}: HTTP ${res.status}, expected 200`); failed = true; continue; }
    const { organization, website } = extractSiteNodes(html);
    if (!organization || !website) { console.error(`${url}: ${!organization ? 'no Organization node' : ''}${!organization && !website ? ' and ' : ''}${!website ? 'no WebSite node' : ''} in the JSON-LD`); failed = true; continue; }
    languages[l] = { organization, website };
    console.log(`  ${l.padEnd(4)} ${pagePath(l)}: Organization + WebSite`);
  }
  if (failed) { console.error('\nNothing written: fix the errors above and run again.'); process.exit(1); }
  const doc = {
    generatedFrom: 'Organization and WebSite JSON-LD nodes of the agent pages /agent, /en/agent, /no/agent, /fr/agent, /frbg/agent, /nl/agent (tools/export-site-jsonld.mjs)',
    languages,
  };
  fs.mkdirSync(path.dirname(opts.out), { recursive: true });
  fs.writeFileSync(opts.out, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  console.log(`\nWrote ${opts.out}`);
}

await main();
