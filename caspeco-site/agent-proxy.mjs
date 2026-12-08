// @ts-check
/**
 * Caspeco agent proxy kit (copy-in file for the MAIN site, www.caspeco.com).
 *
 * The agent layer (agent pages, /agent/v1 JSON API, /mcp, llms.txt, ai.txt, OpenAPI, API catalog,
 * the agent /.well-known files) runs as its own Vercel project. The main site proxies exactly these
 * paths to it with `beforeFiles` rewrites, so every public URL stays https://www.caspeco.com/... .
 *
 * Zero imports, plain ESM. Safe in next.config.(mjs|ts), in middleware.ts (Next 15, Edge runtime)
 * and in proxy.ts (Next 16). See README.md next to this file.
 *
 *   next.config:        rewrites: { beforeFiles: [...agentRewrites(), ...yours] }
 *   middleware / proxy: if (isAgentPath(request.nextUrl.pathname)) return NextResponse.next();
 *
 * `isAgentPath()` matches exactly the paths that `agentRewrites()` sends to the agent project
 * (same lists, same matching rules as Next's rewrite matcher: case-insensitive, one optional
 * trailing slash). `/sv/agent` is deliberately NOT an agent path: the main site's middleware
 * 301-redirects it to `/agent` like every other `/sv/*` URL.
 */

/** Fallback when AGENT_ORIGIN is not set. */
export const DEFAULT_AGENT_ORIGIN = 'https://caspeco-agent.vercel.app';

/**
 * Origin of the agent project (scheme + host, no path, no trailing slash).
 * Read from the env var AGENT_ORIGIN. Caspeco MUST set AGENT_ORIGIN on the main project to the agent
 * project's production domain (the default above is only a placeholder for the expected project name).
 * Never point it at a preview deployment URL.
 * Not validated here (a throw at module load would break the middleware); agentRewrites() validates it,
 * so a bad value fails the main site's build instead.
 * @type {string}
 */
export const AGENT_ORIGIN = stripSlash(
  (typeof process !== 'undefined' && process.env && process.env.AGENT_ORIGIN) || DEFAULT_AGENT_ORIGIN,
);

/** Languages with a prefixed agent page. Swedish (sv) is the unprefixed root: `/agent`. */
export const AGENT_LANGS = Object.freeze(/** @type {const} */ (['en', 'no', 'fr', 'frbg', 'nl']));

/** The six agent pages: `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent`. */
export const AGENT_PAGE_PATHS = Object.freeze(['/agent', ...AGENT_LANGS.map((l) => `/${l}/agent`)]);

/** Root discovery files. */
export const AGENT_FILE_PATHS = Object.freeze([
  '/llms.txt',
  '/llms-full.txt',
  '/ai.txt',
  '/api-catalog.json',
  '/openapi.json',
]);

/** The only /.well-known paths owned by the agent project. Other /.well-known files stay on the main site. */
export const AGENT_WELL_KNOWN_PATHS = Object.freeze([
  '/.well-known/ard.json',
  '/.well-known/api-catalog',
  '/.well-known/mcp/server-card.json',
]);

/** Paths proxied together with everything below them (`/agent/v1`, `/agent/v1/*`, `/mcp`, `/mcp/*`). */
export const AGENT_TREE_PATHS = Object.freeze(['/agent/v1', '/mcp']);

/**
 * assetPrefix of the agent project. Only paths BELOW it are proxied (`/agent-static/_next/...`);
 * `/agent-static` itself is not.
 */
export const AGENT_ASSET_PREFIX = '/agent-static';

/** Every path matched exactly (one trailing slash tolerated). */
export const AGENT_EXACT_PATHS = Object.freeze([
  ...AGENT_PAGE_PATHS,
  ...AGENT_TREE_PATHS,
  ...AGENT_FILE_PATHS,
  ...AGENT_WELL_KNOWN_PATHS,
]);

/** Rewrite sources, in the order used by agentRewrites(). */
export const AGENT_REWRITE_SOURCES = Object.freeze([
  '/agent',
  `/:lang(${AGENT_LANGS.join('|')})/agent`,
  ...AGENT_TREE_PATHS.flatMap((p) => [p, `${p}/:path*`]),
  ...AGENT_FILE_PATHS,
  ...AGENT_WELL_KNOWN_PATHS,
  `${AGENT_ASSET_PREFIX}/:path+`,
]);

/** @typedef {{ source: string, destination: string }} AgentRewrite */

/**
 * `beforeFiles` rewrites that send every agent path to the agent project, same path on the origin.
 * Spread them FIRST into `rewrites().beforeFiles` of the main site's next.config.
 * @param {string} [origin] agent project origin; defaults to AGENT_ORIGIN. A trailing slash is removed.
 * @returns {AgentRewrite[]}
 */
export function agentRewrites(origin = AGENT_ORIGIN) {
  const o = normalizeOrigin(origin);
  return AGENT_REWRITE_SOURCES.map((source) => ({
    source,
    // Regex constraints are only valid in the source: '/:lang(en|...)/agent' -> '/:lang/agent'.
    destination: o + source.replace(/^\/:lang\([^)]*\)/, '/:lang'),
  }));
}

const EXACT = new Set(AGENT_EXACT_PATHS);
/** One or more non-empty segments: `/a`, `/a/b.js`. */
const SEGMENTS = /^(?:\/[^/]+)+$/;

/**
 * True for the paths the main site proxies to the agent project. Call it first in middleware.ts /
 * proxy.ts and return `NextResponse.next()`: middleware runs BEFORE `beforeFiles` rewrites, so without
 * this the locale logic would rewrite `/llms.txt` to `/sv/llms.txt` and the agent rewrite never matches.
 *
 * Matches: the six agent pages (not `/sv/agent`), `/agent/v1` and `/agent/v1/*`, `/mcp` and `/mcp/*`,
 * the five root files, the three agent /.well-known paths, `/agent-static/*`.
 * Like Next's rewrite matcher it ignores case and one trailing slash.
 * @param {string} pathname e.g. `request.nextUrl.pathname`
 * @returns {boolean}
 */
export function isAgentPath(pathname) {
  if (typeof pathname !== 'string' || pathname.charCodeAt(0) !== 47 /* '/' */) return false;
  let p = pathname.toLowerCase();
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  if (EXACT.has(p)) return true;
  for (const base of AGENT_TREE_PATHS) {
    if (p.startsWith(`${base}/`) && SEGMENTS.test(p.slice(base.length))) return true;
  }
  return p.startsWith(`${AGENT_ASSET_PREFIX}/`) && SEGMENTS.test(p.slice(AGENT_ASSET_PREFIX.length));
}

/**
 * @param {string} value
 * @returns {string}
 */
function stripSlash(value) {
  return String(value).trim().replace(/\/+$/, '');
}

/**
 * @param {string} origin
 * @returns {string}
 */
function normalizeOrigin(origin) {
  const o = stripSlash(origin);
  if (!/^https?:\/\/[^/?#\s]+$/i.test(o)) {
    throw new Error(`agent-proxy: AGENT_ORIGIN must be an origin like https://agent.example.com, got "${origin}"`);
  }
  return o;
}
