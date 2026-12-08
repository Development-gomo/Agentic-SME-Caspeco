# caspeco-site: copy-in kit for www.caspeco.com

The agent layer runs as its own Vercel project (`caspeco-agent`, Root Directory `caspeco-api`). The main site (www.caspeco.com, headless WordPress + Next.js) proxies the agent paths to it with `beforeFiles` rewrites. Visitors, agents and search engines only ever see `https://www.caspeco.com/...`.

| File | What it is |
|---|---|
| `agent-proxy.mjs` | Zero-import ESM module: `AGENT_ORIGIN`, the path lists, `agentRewrites()`, `isAgentPath()`. Copy it unchanged into Caspeco's repo as `lib/agent-proxy.mjs` (the path the patch guide and the snippets below use; with `src/` use `src/lib/agent-proxy.mjs` and adjust the import paths). Works in `next.config.(mjs\|ts)`, `middleware.ts` (Next 15, Edge) and `proxy.ts` (Next 16). |
| `site-jsonld.json` | Organization + WebSite JSON-LD per language for the main site's layout (patch 10). Generated, do not edit by hand. |
| `README.md` | This file. Full patch text: `docs/CHANGES-TO-EXISTING-CODE.md` (patches 0 to 15). |

## Proxied paths

| Rewrite source (`beforeFiles`) | Destination on `AGENT_ORIGIN` |
|---|---|
| `/agent`, `/:lang(en\|no\|fr\|frbg\|nl)/agent` | same path (`/:lang/agent`) |
| `/agent/v1`, `/agent/v1/:path*` | same path |
| `/mcp`, `/mcp/:path*` | same path |
| `/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/api-catalog.json`, `/openapi.json` | same path |
| `/.well-known/ard.json`, `/.well-known/api-catalog`, `/.well-known/mcp/server-card.json` | same path |
| `/agent-static/:path+` | same path (the agent project's `assetPrefix`: its JS and CSS) |

Not proxied: `/sv/agent` (the main middleware 301s it to `/agent`, like every `/sv/*` URL), `/robots.txt`, `/sitemap.xml`, any other `/.well-known/*` file, everything else.

## 1. next.config: rewrites (patch 0, blocker)

`beforeFiles` rewrites run before `public/` files and pages, so the agent project wins even if a stale `public/llms.txt` still exists. If `rewrites()` returns an array today, convert it: the existing entries become `afterFiles` (that is what an array means).

```ts
// next.config.ts (or .mjs)
import { agentRewrites } from './lib/agent-proxy.mjs';

const nextConfig = {
  async rewrites() {
    return {
      beforeFiles: [...agentRewrites()],   // first
      afterFiles: [/* the existing array entries */],
      fallback: [],
    };
  },
};
export default nextConfig;
```

`agentRewrites(origin = AGENT_ORIGIN)` strips a trailing slash and throws on anything that is not a bare `http(s)://host[:port]` origin, so a bad `AGENT_ORIGIN` fails the build rather than production.

## 2. middleware.ts / proxy.ts: passthrough (patch 1, blocker)

Next's order is headers, redirects, **middleware/proxy**, `beforeFiles` rewrites, `public/`, pages. The locale middleware therefore sees `/llms.txt` first and would rewrite it to `/sv/llms.txt`, which no agent rewrite matches. Return early, before any locale logic, `/sv` redirect or i18n library call:

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { isAgentPath } from './lib/agent-proxy.mjs';

/** Last path segment contains a dot (/foo.json, /.env): a file, never a WordPress page (patch 1). */
const FILE_LIKE = /\/[^/]*\.[^/]*$/;

// Next 15: middleware.ts, `export function middleware`. Next 16: proxy.ts, `export function proxy`.
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isAgentPath(pathname)) return NextResponse.next();   // the beforeFiles rewrite does the rest
  if (FILE_LIKE.test(pathname)) return NextResponse.next(); // patch 1, see below
  // ...existing locale logic, unchanged (incl. /sv/* -> /* 301, so /sv/agent -> /agent)...
}
```

- `isAgentPath()` matches exactly the rewrite sources above, with the same rules as Next's rewrite matcher (case-insensitive, one optional trailing slash). It does not match `/sv/agent` or lookalikes (`/agentx`, `/agent-staticx`, `/mcpfoo`, `/en/agent/x`, `/.well-known/mcp/other.json`).
- `FILE_LIKE = /\/[^/]*\.[^/]*$/` is not part of the kit: it is main-site 404 hygiene (patch 1 + 3c). File-like paths (`/foo.json`, `/.env`, `/wp-login.php`) are never WordPress pages, so they must not be rewritten to `/sv/...` and answered with a 200 HTML soft 404.
- `config.matcher`: keep it broad. If it already excludes some agent paths the middleware simply does not run for them, which is fine.

## 3. Environment

Main project: only `AGENT_ORIGIN` = the agent project's **production** domain (never a preview URL). The default in `agent-proxy.mjs` (`https://caspeco-agent.vercel.app`) is a placeholder; set the variable. All secrets (HMAC, HubSpot, diagnostics token, `AGENT_CLIENT_IP_HEADER`) live on the agent project only. After each agent release, purge the main project's CDN cache if proxied responses were cached.

## 4. Link header in headers() (patch 5)

The agent project sends its own `Link` header on the agent pages. If the main `headers()` adds a site-wide `Link` (sitemap, robots, api-catalog, ...), exclude the agent paths so they do not get two:

```ts
source: '/((?!agent(?:/|$)|agent-static/|(?:en|no|fr|frbg|nl)/agent/?$|mcp(?:/|$)|\\.well-known/|_next/|llms(?:-full)?\\.txt|ai\\.txt|openapi\\.json|api-catalog\\.json).*)',
```

## 5. site-jsonld.json (patch 10)

The main layout embeds the Organization and WebSite JSON-LD for its language from this file, so main pages and agent pages describe the company identically. It is exported from the running agent pages:

```bash
node tools/export-site-jsonld.mjs --base-url https://www.caspeco.com
```

Re-export (and re-copy into Caspeco's repo) whenever `agent-data/company.json` changes; `tools/validate-package.mjs --strict --base-url ...` fails if the file and the live agent pages differ.

## 6. Vercel Firewall (two projects)

- **Main project (www)**: rule A (rate limit `POST /agent/v1/demo-request.json`) and optional rule C (`POST /mcp`), both keyed on real client IPs; rule B (Bypass) extended with `/agent`, `/:lang/agent` and prefix `/agent-static/`; AI Bots managed ruleset Off or Log.
- **Agent project**: Bot Protection and AI Bots Off or Log; Attack Challenge Mode only during an attack. Add IP rate-limit rules mirroring A and C **only after** the diagnostics check (DEPLOYMENT.md, L2) shows real client IPs arriving there; otherwise none, the main project's rules do the work.

## 7. Fallback if client IPs do not arrive (R2, documented, not built)

If the agent project sees the proxy's IP instead of the visitor's, drop the `beforeFiles` rewrites and let the main middleware proxy instead: for `isAgentPath(pathname)` return `NextResponse.rewrite(new URL(pathname + search, AGENT_ORIGIN), { request: { headers } })` with two added request headers: the client IP (from the main project's trusted `x-forwarded-for` / `x-vercel-forwarded-for`) and a shared secret. On the agent project set `AGENT_CLIENT_IP_HEADER` to that header name and reject requests without the secret. Costs a middleware invocation per agent request.

## Check

```bash
for p in /agent /en/agent /agent/v1/index.json /mcp /llms.txt /.well-known/ard.json; do
  curl -s -o /dev/null -w "%{http_code} $p\n" "https://www.caspeco.com$p"
done
curl -sI https://www.caspeco.com/sv/agent | grep -i '^location'   # .../agent (301)
node tools/smoke-test.mjs --mode site --base-url https://www.caspeco.com
```
