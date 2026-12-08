#!/usr/bin/env node
/**
 * smoke-test.mjs - black-box smoke test of the Caspeco agent layer against a running site.
 *
 * Usage: node tools/smoke-test.mjs [--base-url http://localhost:3000] [--mode agent|site] [--agent-origin URL]
 *                                  [--allow-lead-test] [--timeout 20000] [--verbose]
 *   --mode             agent = the standalone agent app is tested directly (its own deployment or `next start`);
 *                      site  = www.caspeco.com (or a main-site simulator) proxying the agent paths to the agent app.
 *                      Default: site when the base origin is https://www.caspeco.com, otherwise agent.
 *                      Agent mode: /sitemap.xml is skipped, /robots.txt must contain "Disallow: /", an unknown page
 *                      must be 404 (FAIL otherwise). Site mode: an unknown page that is not 404 is only a WARNING.
 *   --agent-origin     origin of the agent deployment behind the proxy (e.g. https://caspeco-agent.vercel.app).
 *                      Optional. Used by the host-leak checks: that string must not appear in any response.
 *                      Host-leak checks in both modes: no "vercel.app" and no --agent-origin string in the discovery
 *                      bodies, the six agent pages or any Location header; in agent mode the base origin must not
 *                      appear there either.
 *   --allow-lead-test  also sends ONE real demo-request submission (test data, fake address). Without this flag no
 *                      request that could create a lead is ever sent. (The honeypot check always runs: a filled
 *                      honeypot is answered with a fake 202 and never forwarded, or 503 not_configured like a real
 *                      request when WordPress delivery is not set up.) A second lead test within 10 minutes is
 *                      answered from the Next.js dedupe (same lead id, not forwarded).
 *                      A 429 on the lead or honeypot test is a WARNING, not a failure: the consent checks just
 *                      before it can trip the Firewall rule (5 POST per 60 s) or the app limits. Rerun after 60 s.
 * smoke-test.ps1 and smoke-test.sh only delegate to this file, so all three run exactly the same checks.
 * Exit code: 0 = all required checks passed (warnings allowed), 1 = a check failed, 2 = bad usage.
 * Secrets are never needed and never printed. Node 20+, ESM, no dependencies.
 */
const LANGS = ['sv', 'en', 'no', 'fr', 'frbg', 'nl'];
/** <html lang> per language (BCP47 in lib/agent/i18n.ts; keep in sync). */
const BCP47 = { sv: 'sv-SE', en: 'en', no: 'nb-NO', fr: 'fr-FR', frbg: 'fr-BE', nl: 'nl' };
/** The only origin allowed to POST demo requests from a browser (ACTION_CORS_ORIGIN in lib/agent/config.ts). */
const ACTION_ORIGIN = 'https://www.caspeco.com';
/** A third-party origin: /mcp must refuse it with 403 (MCP_ALLOWED_ORIGINS in lib/agent/config.ts, V-01). */
const EVIL_ORIGIN = 'https://evil.example';
const RATE_LIMITED_HINT = 'rate limited (429), rerun after 60 s';
const opts = { baseUrl: 'http://localhost:3000', mode: '', agentOrigin: '', allowLead: false, timeout: 20000, verbose: false };
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) { console.error(`Missing value for ${a}`); process.exit(2); } return v; };
    if (a === '--base-url') opts.baseUrl = val().replace(/\/+$/, '');
    else if (a === '--mode') { opts.mode = val(); if (!['agent', 'site'].includes(opts.mode)) { console.error('--mode must be "agent" or "site"'); process.exit(2); } }
    else if (a === '--agent-origin') opts.agentOrigin = val().replace(/\/+$/, '');
    else if (a === '--allow-lead-test') opts.allowLead = true;
    else if (a === '--timeout') opts.timeout = Number(val()) || 20000;
    else if (a === '--verbose') opts.verbose = true;
    else if (a === '-h' || a === '--help') { console.log('Usage: node smoke-test.mjs [--base-url URL] [--mode agent|site] [--agent-origin URL] [--allow-lead-test] [--timeout ms] [--verbose]'); process.exit(0); }
    else { console.error(`Unknown argument: ${a}`); process.exit(2); }
  }
  if (!opts.mode) opts.mode = opts.baseUrl === ACTION_ORIGIN ? 'site' : 'agent';
}
const AGENT_MODE = opts.mode === 'agent';

/* ------------------------------------------------------------------ harness */
const results = { pass: 0, fail: 0, warn: 0, skip: 0 };
const failures = [];
function record(kind, name, detail = '') {
  results[kind]++;
  const tag = { pass: 'PASS', fail: 'FAIL', warn: 'WARN', skip: 'SKIP' }[kind];
  if (kind !== 'pass' || opts.verbose) console.log(`  [${tag}] ${name}${detail ? ` - ${detail}` : ''}`);
  else console.log(`  [PASS] ${name}`);
  if (kind === 'fail') failures.push(`${name}${detail ? ` - ${detail}` : ''}`);
}
const section = (t) => console.log(`\n${t}`);

async function req(path, { method = 'GET', headers = {}, body, raw = false } = {}) {
  const url = /^https?:/.test(path) ? path : opts.baseUrl + path;
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method, headers: { 'User-Agent': 'Caspeco-SmokeTest/1.0', ...headers }, body, redirect: 'manual', signal: AbortSignal.timeout(opts.timeout) });
    const text = await res.text();
    const loc = res.headers.get('location');
    if (loc) scanned.push({ name: `Location of ${path}`, text: loc });
    return { url, status: res.status, headers: res.headers, text, ms: Date.now() - t0, ct: (res.headers.get('content-type') || '').toLowerCase(), error: '' };
  } catch (e) {
    return { url, status: 0, headers: new Headers(), text: '', ms: Date.now() - t0, ct: '', error: e?.name === 'TimeoutError' ? 'timeout' : String(e?.cause?.code || e?.message || e) };
  }
}
/** Bodies (discovery files, agent pages) and Location headers that the host-leak check scans at the end. */
const scanned = [];
/** req() + remember the body for the host-leak check. */
async function scan(path, init) {
  const r = await req(path, init);
  if (!r.error) scanned.push({ name: path, text: r.text });
  return r;
}
const parseJson = (t) => { try { return JSON.parse(t); } catch { return undefined; } };

/** check(name, response, {status, ct (regex), utf8, json, minLen, test(res, json) -> string|undefined}) */
function check(name, r, { status = 200, ct, utf8 = false, json = false, minLen = 0, test, warnOnly = false } = {}) {
  const problems = [];
  let j;
  if (r.error) problems.push(`request failed: ${r.error}`);
  else {
    if (r.status !== status) problems.push(`status ${r.status}, expected ${status}`);
    if (ct && !ct.test(r.ct)) problems.push(`content-type "${r.ct}" does not match ${ct}`);
    if (utf8 && !/charset=utf-8/.test(r.ct)) problems.push(`content-type lacks charset=utf-8 ("${r.ct}")`);
    if (r.text.length < minLen) problems.push(`body too short (${r.text.length} chars)`);
    if (json) { j = parseJson(r.text); if (j === undefined) problems.push('body is not valid JSON'); }
    if (test && !problems.length) { const m = test(r, j); if (m) problems.push(m); }
  }
  if (!problems.length) record('pass', name, `${r.status} ${r.ms}ms`);
  else record(warnOnly ? 'warn' : 'fail', name, problems.join('; '));
  return j;
}

/* ------------------------------------------------------------------ tests */
async function discovery() {
  section('Discovery files');
  const txt = /^text\/plain/;
  check('/llms.txt', await scan('/llms.txt'), { ct: txt, utf8: true, minLen: 200, test: (r) => (/caspeco/i.test(r.text) ? (/\]\(\s*https?:\/\/www\.caspeco\.com\/sv\//.test(r.text) ? 'links contain /sv/ prefix' : '') : 'does not mention Caspeco') });
  check('/llms-full.txt', await scan('/llms-full.txt'), { ct: txt, utf8: true, minLen: 500 });
  check('/ai.txt', await scan('/ai.txt'), { ct: txt, utf8: true, minLen: 100, test: (r) => (/allow-training:\s*no/i.test(r.text) ? '' : 'no "Allow-Training: no" line') });
  check('/openapi.json', await scan('/openapi.json'), { ct: /application\/vnd\.oai\.openapi\+json/, json: true, test: (r, j) => (/^3\.1\./.test(j.openapi || '') && j.paths ? '' : 'not an OpenAPI 3.1 document with paths') });
  check('/api-catalog.json', await scan('/api-catalog.json'), { ct: /application\/json/, json: true });
  check('/.well-known/api-catalog', await scan('/.well-known/api-catalog'), { ct: /application\/linkset\+json/, json: true, test: (r, j) => (Array.isArray(j.linkset) ? '' : 'no "linkset" array') });
  check('/.well-known/ard.json', await scan('/.well-known/ard.json'), { ct: /application\/json/, json: true });
  check('/.well-known/mcp/server-card.json', await scan('/.well-known/mcp/server-card.json'), { ct: /application\/(mcp-server-card\+)?json/, json: true });
  if (AGENT_MODE) {
    // The standalone agent app must stay out of search indexes; the canonical robots.txt and sitemap.xml belong to www.
    check('/robots.txt (agent app: Disallow: /)', await req('/robots.txt'), { ct: txt, minLen: 10, test: (r) => (/^\s*Disallow:\s*\/\s*$/im.test(r.text) ? '' : 'no "Disallow: /" line') });
    record('skip', '/sitemap.xml', 'agent mode: the sitemap belongs to the main site');
  } else {
    check('/robots.txt', await req('/robots.txt'), { ct: txt, minLen: 10 });
    check('/sitemap.xml', await req('/sitemap.xml'), { ct: /xml/, minLen: 100 });
  }
}

async function api() {
  section('JSON API /agent/v1');
  const json = { ct: /application\/json/, utf8: true, json: true };
  check('/agent/v1 -> 308 to /agent/v1/index.json', await req('/agent/v1'), { status: 308, test: (r) => (/\/agent\/v1\/index\.json$/.test(r.headers.get('location') || '') ? '' : `Location is "${r.headers.get('location')}"`) });
  const idx = check('/agent/v1/index.json', await req('/agent/v1/index.json'), json);
  check('/agent/v1/schema.json', await req('/agent/v1/schema.json'), { ...json, ct: /application\/(schema\+)?json/ });
  const resources = ['company', 'products', 'solutions', 'industries', 'integrations', 'case-studies', 'articles', 'faq', 'support', 'pages'];
  const bodies = {};
  for (const r of resources) {
    bodies[r] = check(`/agent/v1/${r}.json`, await req(`/agent/v1/${r}.json`), {
      ...json,
      test: (res, j) => {
        if (!j.meta || !j.meta.api_version) return 'envelope has no meta.api_version';
        if (!/public/.test(res.headers.get('cache-control') || '')) return `Cache-Control not public ("${res.headers.get('cache-control')}")`;
        if (res.headers.get('access-control-allow-origin') !== '*') return 'no CORS Access-Control-Allow-Origin: *';
        if (!/rel="service-desc"/.test(res.headers.get('link') || '')) return 'Link header lacks rel="service-desc"';
        return j.lang === 'sv' ? '' : `lang is "${j.lang}", expected default sv`;
      },
    });
  }
  check('/agent/v1/search.json?q=kassa', await req('/agent/v1/search.json?q=kassa'), { ...json, test: (r, j) => (Array.isArray(j.items) ? '' : 'no items array') });
  // item endpoints from list data
  const firstId = (k) => bodies[k]?.items?.[0]?.id;
  for (const [coll, key] of [['products', 'products'], ['integrations', 'integrations'], ['case-studies', 'case-studies']]) {
    const id = firstId(key);
    if (!id) { record('skip', `/agent/v1/${coll}/{id}.json`, `no ${coll} in data yet`); continue; }
    check(`/agent/v1/${coll}/${id}.json`, await req(`/agent/v1/${coll}/${encodeURIComponent(id)}.json`), { ...json, test: (r, j) => (j.item || j.id ? '' : 'no item in response') });
  }
  check('item not found -> 404 JSON', await req('/agent/v1/products/product-does-not-exist-xyz.json'), { status: 404, ...json, test: (r, j) => (j.error?.code === 'not_found' ? '' : `error.code is "${j.error?.code}"`) });

  section('Languages (?lang=)');
  for (const l of LANGS) check(`products.json?lang=${l}`, await req(`/agent/v1/products.json?lang=${l}`), { ...json, test: (r, j) => (j.lang === l ? '' : `envelope lang "${j.lang}"`) });
  check('products.json?lang=all', await req('/agent/v1/products.json?lang=all'), { ...json, test: (r, j) => (j.lang === 'all' ? '' : `envelope lang "${j.lang}"`) });
  check('invalid lang -> 400', await req('/agent/v1/products.json?lang=de'), { status: 400, ...json, test: (r, j) => (j.error?.code === 'invalid_lang' ? '' : `error.code is "${j.error?.code}"`) });
  // V-02: Object.prototype names must not be taken for language aliases.
  for (const r of ['products', 'company']) check(`${r}.json?lang=constructor -> 400`, await req(`/agent/v1/${r}.json?lang=constructor`), { status: 400, ...json, test: (res, j) => (j.error?.code === 'invalid_lang' ? '' : `error.code is "${j.error?.code}"`) });

  section('Errors, OPTIONS, methods');
  check('unknown endpoint -> 404 JSON', await req('/agent/v1/nope.json'), { status: 404, ...json, test: (r, j) => (j.error?.code ? '' : 'no error envelope') });
  const opt = await req('/agent/v1/products.json', { method: 'OPTIONS' });
  check('OPTIONS /agent/v1/products.json -> 204 + CORS', opt, { status: 204, test: (r) => (r.headers.get('access-control-allow-origin') === '*' && /GET/.test(r.headers.get('access-control-allow-methods') || '') ? '' : 'missing CORS headers') });
  const opt2 = await req('/agent/v1/demo-request.json', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  check('OPTIONS /agent/v1/demo-request.json -> 204 + CORS', opt2, { status: 204, test: (r) => (/POST/.test(r.headers.get('access-control-allow-methods') || '') ? '' : 'Allow-Methods lacks POST') });
  check(`demo-request CORS origin is ${ACTION_ORIGIN} (not *) + Vary: Origin`, opt2, { status: 204, test: actionCors });
  check('POST on a read endpoint -> 405', await req('/agent/v1/products.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), { status: 405, ...json });
  void idx;
}

async function agentPages() {
  section('Agent pages');
  const paths = ['/agent', ...LANGS.filter((l) => l !== 'sv').map((l) => `/${l}/agent`)];
  let svHtml = '';
  for (const p of paths) {
    const lang = p === '/agent' ? 'sv' : p.split('/')[1];
    const page = await scan(p);
    if (lang === 'sv') svHtml = page.text;
    check(p, page, { ct: /^text\/html/, minLen: 1000, test: (r) => {
      const ld = [...r.text.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
      if (!ld.length) return 'no JSON-LD script';
      if (!ld.some((m) => parseJson(m[1]) !== undefined)) return 'JSON-LD is not valid JSON';
      if (!/hreflang=/i.test(r.text)) return 'no hreflang alternates';
      const htmlLang = /<html\b[^>]*\slang=["']([^"']+)["']/i.exec(r.text)?.[1];
      if (htmlLang !== BCP47[lang]) return `<html lang> is "${htmlLang}", expected "${BCP47[lang]}"`;
      if (!/<link\b[^>]*\brel=["']ard["']/i.test(r.text)) return 'no <link rel="ard">';
      return '';
    } });
  }
  // /sv/agent is a duplicate of /agent: the app (and the main site's middleware) answer 301 -> /agent.
  check('/sv/agent -> 301 to /agent', await req('/sv/agent'), { status: 301, test: (r) => (/\/agent$/.test(r.headers.get('location') || '') ? '' : `Location is "${r.headers.get('location')}"`) });
  // Static assets live under the assetPrefix, so the main site can proxy them without clashing with its own /_next.
  const asset = /\/agent-static\/_next\/[^"'\s<>\\)]+/.exec(svHtml.replace(/&amp;/g, '&'))?.[0];
  if (!asset) record('fail', '/agent-static/_next asset referenced by /agent', 'no /agent-static/_next/... URL found in the /agent HTML (assetPrefix not applied?)');
  else check(`asset ${asset.length > 70 ? `${asset.slice(0, 67)}...` : asset} -> 200`, await req(asset), { status: 200 });
  const bad = await req('/this-should-404-xyz');
  if (bad.status === 404) record('pass', 'unknown page /this-should-404-xyz -> 404', `${bad.status} ${bad.ms}ms`);
  else if (AGENT_MODE) record('fail', 'unknown page /this-should-404-xyz must be 404', `got ${bad.status}${bad.error ? ` ${bad.error}` : ''}`);
  else record('warn', 'unknown page /this-should-404-xyz should be 404', `got ${bad.status}${bad.error ? ` ${bad.error}` : ''} (soft-404 fix is a patch in the existing middleware, see docs/CHANGES-TO-EXISTING-CODE.md)`);
}

/** No internal hostnames in anything a crawler or agent can read: *.vercel.app, the agent origin, (agent mode) the base origin. */
function hostLeaks() {
  section('Host leaks');
  const needles = [['vercel.app', 'vercel.app']];
  if (opts.agentOrigin) needles.push([opts.agentOrigin, '--agent-origin']);
  if (AGENT_MODE && !needles.some(([n]) => n === opts.baseUrl)) needles.push([opts.baseUrl, 'base origin']);
  for (const [needle, label] of needles) {
    const hits = scanned.filter((s) => s.text.toLowerCase().includes(needle.toLowerCase())).map((s) => s.name);
    record(hits.length ? 'fail' : 'pass', `no ${label} ("${needle}") in discovery files, agent pages or Location headers`,
      hits.length ? `found in: ${[...new Set(hits)].slice(0, 8).join(', ')}` : `${scanned.length} responses scanned`);
  }
}

/** demo-request.json must answer the Caspeco origin only, with Vary: Origin (R-09). */
function actionCors(r) {
  const acao = r.headers.get('access-control-allow-origin');
  if (acao !== ACTION_ORIGIN) return `Access-Control-Allow-Origin is "${acao}", expected "${ACTION_ORIGIN}"`;
  if (!/(^|,)\s*origin\s*(,|$)/i.test(r.headers.get('vary') || '')) return `Vary is "${r.headers.get('vary')}", expected to include Origin`;
  return '';
}

/** Read the first JSON-RPC message of a JSON or SSE body. */
function rpcBody(text) {
  const direct = parseJson(text);
  if (direct !== undefined) return direct;
  let last;
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
    if (data) { const j = parseJson(data); if (j !== undefined) last = j; }
  }
  return last;
}
async function rpc(method, params, id, extraHeaders = {}) {
  return req('/mcp', { method: 'POST', headers: { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json', ...extraHeaders }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
}
async function mcp() {
  section('MCP /mcp');
  check('GET /mcp info document is no-store', await req('/mcp', { headers: { Accept: 'application/json' } }), {
    ct: /application\/json/,
    json: true,
    test: (r, j) => {
      const cc = r.headers.get('cache-control') || '';
      if (!/no-store/i.test(cc)) return `Cache-Control is "${cc}", expected no-store`;
      if (r.headers.get('access-control-allow-origin') === '*') return '/mcp must not answer Access-Control-Allow-Origin: * (V-01)';
      return j?.name ? '' : 'no "name" in the info document';
    },
  });
  const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'caspeco-smoke-test', version: '1.0.0' } }, 1);
  let j = init.status === 200 ? rpcBody(init.text) : undefined;
  const ok = init.status === 200 && j?.result?.serverInfo;
  record(ok ? 'pass' : 'fail', 'initialize', ok ? `server "${j.result.serverInfo.name}" ${j.result.serverInfo.version}, protocol ${j.result.protocolVersion}` : `status ${init.status} ${init.error}${init.text ? ` body: ${init.text.slice(0, 150)}` : ''}`);
  if (ok && j.result.serverInfo.name !== 'caspeco') record('warn', 'server name', `"${j.result.serverInfo.name}", expected "caspeco"`);
  const sessionId = init.headers.get('mcp-session-id');
  const extra = sessionId ? { 'Mcp-Session-Id': sessionId } : {};
  try { await rpc('notifications/initialized', undefined, undefined, extra); } catch { /* notification, ignore */ }

  const list = await rpc('tools/list', {}, 2, extra);
  j = list.status === 200 ? rpcBody(list.text) : undefined;
  const tools = j?.result?.tools;
  if (!Array.isArray(tools)) record('fail', 'tools/list', `status ${list.status}, no tools array`);
  else {
    record(tools.length === 14 ? 'pass' : 'fail', 'tools/list returns 14 tools', `got ${tools.length}: ${tools.map((t) => t.name).join(', ')}`);
    const want = ['get_company', 'list_products', 'get_product', 'list_solutions', 'list_industries', 'list_integrations', 'get_integration', 'list_case_studies', 'get_case_study', 'list_articles', 'get_faq', 'get_support_resources', 'search_site', 'submit_demo_request'];
    const missing = want.filter((w) => !tools.some((t) => t.name === w));
    record(missing.length ? 'fail' : 'pass', 'expected tool names present', missing.length ? `missing: ${missing.join(', ')}` : '');
    const demo = tools.find((t) => t.name === 'submit_demo_request');
    if (demo) record(/explicit|asks|authori[sz]/i.test(demo.description || '') ? 'pass' : 'warn', 'submit_demo_request description states the consent rule');
  }
  const call = await rpc('tools/call', { name: 'get_company', arguments: { lang: 'en' } }, 3, extra);
  j = call.status === 200 ? rpcBody(call.text) : undefined;
  const text = j?.result?.content?.[0]?.text;
  const body = typeof text === 'string' ? parseJson(text) : undefined;
  record(text && !j.result.isError && body?.meta ? 'pass' : 'fail', 'tools/call get_company', body?.meta ? `lang "${body.lang}"` : `status ${call.status}, ${JSON.stringify(j?.error || j?.result || call.text.slice(0, 150)).slice(0, 200)}`);
  const bad = await rpc('tools/call', { name: 'get_company', arguments: { lang: 'de' } }, 4, extra);
  j = bad.status === 200 ? rpcBody(bad.text) : undefined;
  record(j?.result?.isError || j?.error ? 'pass' : 'warn', 'invalid lang through MCP is an error result');

  // Origin check (V-01): unknown browser origins get 403 and never reach the handler; allowed ones are echoed.
  const rpc403 = (r, j) => (j?.jsonrpc === '2.0' && j?.error?.code === -32000 && /no-store/i.test(r.headers.get('cache-control') || '') ? '' : `body ${r.text.slice(0, 120)}, Cache-Control "${r.headers.get('cache-control')}"`);
  check(`POST /mcp with Origin ${EVIL_ORIGIN} -> 403`, await rpc('tools/list', {}, 5, { Origin: EVIL_ORIGIN }), { status: 403, json: true, test: rpc403 });
  check(`OPTIONS /mcp with Origin ${EVIL_ORIGIN} -> 403`, await req('/mcp', { method: 'OPTIONS', headers: { Origin: EVIL_ORIGIN, 'Access-Control-Request-Method': 'POST' } }), { status: 403, json: true, test: rpc403 });
  const echo = (r) => (r.headers.get('access-control-allow-origin') === ACTION_ORIGIN && /(^|,)\s*origin\s*(,|$)/i.test(r.headers.get('vary') || '') ? '' : `Access-Control-Allow-Origin "${r.headers.get('access-control-allow-origin')}", Vary "${r.headers.get('vary')}"`);
  check(`OPTIONS /mcp with Origin ${ACTION_ORIGIN} -> 204, origin echoed`, await req('/mcp', { method: 'OPTIONS', headers: { Origin: ACTION_ORIGIN, 'Access-Control-Request-Method': 'POST' } }), { status: 204, test: echo });
  const allowed = await rpc('tools/list', {}, 6, { Origin: ACTION_ORIGIN, ...extra });
  check(`POST /mcp with Origin ${ACTION_ORIGIN} works, origin echoed`, allowed, { status: 200, test: (r) => echo(r) || (Array.isArray(rpcBody(r.text)?.result?.tools) ? '' : 'no tools array') });
}

async function demoRequest() {
  section('Demo request (consent gate)');
  const url = '/agent/v1/demo-request.json';
  const H = { 'Content-Type': 'application/json' };
  const base = (consent) => ({
    person: { name: 'Smoke Test', email: 'smoke-test@example.invalid' },
    company: { name: 'Smoke Test AB', country: 'SE' },
    interest: { products: ['product-pos'], message: 'Automated smoke test, please ignore.', preferred_language: 'sv' },
    agent_context: consent === undefined ? { agent_name: 'caspeco-smoke-test' } : { user_authorized_submission: consent, agent_name: 'caspeco-smoke-test' },
  });
  const err = (code) => (r, j) => (j?.error?.code === code ? '' : `error.code is "${j?.error?.code}", expected "${code}"`);
  const json = { ct: /application\/json/, json: true };
  const mc = await req(url, { method: 'POST', headers: { ...H, Origin: 'https://evil.example' }, body: JSON.stringify(base(undefined)) });
  check('missing consent -> 403 consent_required', mc, { status: 403, ...json, test: err('consent_required') });
  check(`POST demo-request answers CORS origin ${ACTION_ORIGIN} + Vary: Origin`, mc, { status: 403, test: actionCors });
  const f = await req(url, { method: 'POST', headers: H, body: JSON.stringify(base(false)) });
  check('consent false -> 403 (or 400)', f, { status: f.status === 400 ? 400 : 403, ...json, test: (r, j) => (['consent_required', 'validation_failed'].includes(j?.error?.code) ? '' : `error.code is "${j?.error?.code}"`) });
  check('empty body -> 400', await req(url, { method: 'POST', headers: H, body: '' }), { status: 400, ...json });
  check('invalid JSON -> 400', await req(url, { method: 'POST', headers: H, body: '{not json' }), { status: 400, ...json, test: err('invalid_json') });
  check('wrong content-type -> 415', await req(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' }), { status: 415, ...json });
  check('GET on demo-request -> 405', await req(url), { status: 405, ...json });
  const m = await rpc('tools/call', { name: 'submit_demo_request', arguments: { person: { name: 'Smoke Test', email: 'smoke-test@example.invalid' }, company: { name: 'Smoke Test AB', country: 'SE' }, agent_context: { user_authorized_submission: false } } }, 9);
  const mj = m.status === 200 ? rpcBody(m.text) : undefined;
  record(mj?.result?.isError || mj?.error ? 'pass' : 'fail', 'MCP submit_demo_request without consent is rejected');

  // Silent honeypot: a filled website_url_confirm gets a normal-looking 202 and is never forwarded,
  // so this is safe without --allow-lead-test. It runs after the leads-config check (V-07), so a site
  // without WordPress delivery answers it exactly like a real request: 503 not_configured.
  const hp = await req(url, { method: 'POST', headers: H, body: JSON.stringify({ ...base(true), website_url_confirm: 'https://spam.example' }) });
  const hj = parseJson(hp.text);
  if (hp.status === 202 && hj?.status === 'received' && /^caspeco-lead-\d{4}-[0-9A-F]{8}$/.test(hj.lead_id || '')) record('pass', 'filled honeypot -> silent 202 (not forwarded)', `202 ${hp.ms}ms`);
  else if (hp.status === 503 && hj?.error?.code === 'not_configured') record('pass', 'filled honeypot -> 503 not_configured, same as a real request (WordPress delivery not set up)', `503 ${hp.ms}ms`);
  else if (hp.status === 429) record('warn', 'filled honeypot -> silent 202', RATE_LIMITED_HINT);
  else record('fail', 'filled honeypot -> silent 202', `status ${hp.status}${hp.error ? ` ${hp.error}` : ''} body: ${hp.text.slice(0, 200)}`);

  if (!opts.allowLead) { record('skip', 'real submission', 'pass --allow-lead-test to send one test lead (expects 202, or 503 not_configured)'); return; }
  const real = await req(url, { method: 'POST', headers: H, body: JSON.stringify(base(true)) });
  const j = parseJson(real.text);
  if (real.status === 202 && j?.status === 'received' && /^caspeco-lead-\d{4}-[0-9A-F]{8}$/.test(j.lead_id || '')) record('pass', 'real submission accepted', `202, ${j.lead_id}`);
  else if (real.status === 503 && j?.error?.code === 'not_configured') record('pass', 'real submission -> 503 not_configured (WordPress delivery not set up yet; expected before go-live)');
  else if (real.status === 429) record('warn', 'real submission', `${RATE_LIMITED_HINT} (Firewall rule A, or the per-email limit of 2 per 24 h for smoke-test@example.invalid)`);
  else record('fail', 'real submission', `status ${real.status}${real.error ? ` ${real.error}` : ''} body: ${real.text.slice(0, 200)}`);
}

/* ------------------------------------------------------------------ run */
console.log(`Caspeco agent smoke test against ${opts.baseUrl} (mode: ${opts.mode}${opts.agentOrigin ? `, agent origin ${opts.agentOrigin}` : ''})${opts.allowLead ? ' (lead test ENABLED)' : ''}`);
const probe = await req('/robots.txt');
if (probe.status === 0) { console.error(`\nCannot reach ${opts.baseUrl}: ${probe.error}. Is the site running?`); process.exit(1); }
await discovery();
await api();
await agentPages();
await mcp();
await demoRequest();
hostLeaks();

console.log(`\nSUMMARY: ${results.pass} passed, ${results.fail} failed, ${results.warn} warning(s), ${results.skip} skipped`);
if (failures.length) { console.log('\nFailed checks:'); for (const f of failures) console.log(`  - ${f}`); }
process.exit(results.fail ? 1 : 0);
