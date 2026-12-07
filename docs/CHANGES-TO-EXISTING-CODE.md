# Changes to Caspeco's existing code

Patches that Caspeco's developers apply to the **existing** Next.js app (and to WordPress content and Vercel settings) so the agentic web package works and the issues found in the 2026-12-02 audit are fixed.

We have no access to the Caspeco repository. File names below are inferred from live evidence (`X-Matched-Path`, `X-Nextjs-Rewritten-Path`, RSC payloads, HTML). Where a file name is a guess it says "likely". Evidence for every item is in [AUDIT-FINDINGS-2026-12-02.md](AUDIT-FINDINGS-2026-12-02.md); the request flow is in [ARCHITECTURE.md](ARCHITECTURE.md).

Code targets **App Router on Next.js 15.5 and 16.x** (async `params`). Import paths use `@/` for the project root; change them if the app has no `@/*` alias or uses `src/`.

## Summary

| # | Priority | Change | Area |
|---|---|---|---|
| 1 | **Blocker** | Middleware/proxy: let agent paths through with `isAgentPath()`, stop rewriting file-like paths to `/sv` | `middleware.ts` / `proxy.ts` |
| 2 | **Blocker** | Delete `public/llms.txt` | `public/` |
| 3 | High | Real 404 status (today: 200 + noindex soft 404) | `app/[lang]/…` pages, `loading.tsx`, layout |
| 4 | High | Vercel Firewall: bypass bot challenges for agent paths, rate-limit demo POST | Vercel dashboard |
| 5 | High | Discovery `<link>` tags in the root layout (`ard`, `api-catalog`, `service-desc`, llms.txt) | `app/[lang]/layout.tsx` |
| 6 | High | robots.txt: `Disallow: /` for the training crawlers, `Content-Signal` (ai-train=no) and `Disallow: /api/` in every group, discovery comments, keep retrieval bots allowed | robots source file (`public/robots.txt` or a route handler) |
| 7 | High | FAQ answers in the initial HTML; decode entities in FAQPage JSON-LD | FAQ component |
| 8 | High | hreflang in `generateMetadata` + `xhtml:link` alternates in the sitemap | page metadata, `app/sitemap.ts` |
| 9 | Medium | `<html lang>` as BCP 47 (`frbg` → `fr-BE`, `no` → `nb-NO`) | `app/[lang]/layout.tsx` |
| 10 | Medium | Organization + WebSite JSON-LD in the layout, Article JSON-LD with dates | layout, article template |
| 11 | Medium | Add the six `/agent` URLs to the sitemap | `app/sitemap.ts` |
| 12 | Medium | Link developers.caspeco.se from the six Integrations pages | WordPress content / template |
| 13 | Medium | Fix the `/integrations` 301 link, 8 broken switcher alternates, `-2`/`-2-2` duplicates | WordPress, `next.config` redirects |
| 14 | Medium | SEO hygiene: 81 articles with several `<h1>`, 62 pages without meta description, `og:type` | article renderer, WP, metadata |
| 15 | Optional | WebMCP tool for the demo request (unscored Lighthouse audits) | client component |

Ship **1 and 2 in the same deploy as the package** (`caspeco-api/app/**`, `caspeco-api/lib/agent/**`, `caspeco-api/agent-data/**`). Without patch 1 no agent route is reachable; without patch 2 the build fails.

---

## 1. BLOCKER: middleware/proxy passthrough

### Why

The site middleware rewrites every path that has no language prefix to `/sv/…`. Unknown paths then render the `[lang]/[slug]` or `[lang]/[slug]/[...rest]` page and answer **200 HTML**. Today:

```text
$ curl -sI https://www.caspeco.com/.well-known/ard.json
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
X-Matched-Path: /[lang]/[slug]/[...rest]
X-Nextjs-Rewritten-Path: /sv/.well-known/ard.json
```

Same for `/llms-full.txt`, `/ai.txt`, `/openapi.json`, `/api-catalog.json`, `/.well-known/api-catalog`, `/mcp`, `/agent/v1/index.json`, `/does-not-exist.json`, `/.env`, `/wp-login.php` (all 200 `text/html`). This is why PageSpeed's `ard-schema` audit fails ("Malformed JSON … Unexpected token '<'"). After the package is deployed, the same rewrite would hide every package route behind `/sv/...`.

Only `/llms.txt`, `/robots.txt`, `/sitemap.xml` and `/api/*` escape the rewrite today.

### Where

`middleware.ts` (Next 15) or `proxy.ts` (Next 16) at the project root or in `src/`. The helper is in the package: `caspeco-api/lib/agent/passthrough.ts` (re-exports the lists from `lib/agent/config.ts`).

### Paths that must pass through untouched

| Kind | Paths |
|---|---|
| Exact | `/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/openapi.json`, `/api-catalog.json`, `/.well-known/ard.json`, `/.well-known/api-catalog`, `/agent/v1`, `/agent/v1/`, `/mcp` |
| Prefix `/agent/v1/` | `index.json`, `schema.json`, `company.json`, `products.json`, `products/{id}.json`, `solutions.json`, `industries.json`, `integrations.json`, `integrations/{id}.json`, `case-studies.json`, `case-studies/{id}.json`, `articles.json`, `faq.json`, `support.json`, `pages.json`, `search.json`, `demo-request.json` (POST) |
| Prefix `/mcp/` | any future path below `/mcp/` (the MCP server itself is the exact path `/mcp`) |
| Prefix `/.well-known/mcp/` | `/.well-known/mcp/server-card.json` |
| Already bypassed, keep as is | `/robots.txt`, `/sitemap.xml`, `/api/*` |

The broad `/.well-known/` prefix is **not** passed through any more (review finding R-24). Only the three agent paths bypass the middleware: `/.well-known/ard.json`, `/.well-known/api-catalog` and `/.well-known/mcp/*`. Anything else under `/.well-known/` (for example `apple-app-site-association`, `assetlinks.json`, `security.txt`) keeps going through Caspeco's existing middleware logic. List what the site serves there today before deploying (see DEPLOYMENT-CHECKLIST.md).

**Not** passed through: the agent pages `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent`. They are normal localized pages: `/agent` must keep being rewritten to `/sv/agent` (served by `app/[lang]/agent/page.tsx`), and `/sv/agent` must keep 301-redirecting to `/agent` like every other `/sv/*` path.

### Code

Put the two early returns at the very top of the existing function, before any locale detection, `/sv` redirect, i18n library call (for example `next-intl`'s middleware) or rewrite.

Next 15, `middleware.ts`:

```ts
import { NextResponse, type NextRequest } from 'next/server';
import { isAgentPath } from '@/lib/agent/passthrough';

/**
 * Last path segment contains a dot: /foo.json, /.env, /wp-login.php, /favicon.ico.
 * No page on caspeco.com has a dot in its path (0 of the 653 sitemap URLs), so these are
 * files, never WordPress pages. Let Next serve public/ files and rewrites, or answer 404.
 */
const FILE_LIKE = /\/[^/]*\.[^/]*$/;

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Agent layer (discovery files, the three agent /.well-known paths, /mcp, /agent/v1): never localize, never rewrite.
  if (isAgentPath(pathname)) return NextResponse.next();

  // 2. File-like paths: never rewrite to /sv/... (today they become 200 HTML soft 404s).
  if (FILE_LIKE.test(pathname)) return NextResponse.next();

  // 3. ...existing logic, unchanged: redirect /sv/* -> /*, rewrite /* -> /sv/*, etc.
}

// Keep the existing `export const config = { matcher: ... }` unchanged.
```

Next 16, `proxy.ts`: identical body; the file is `proxy.ts` and the export is `proxy`:

```ts
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isAgentPath(pathname)) return NextResponse.next();
  if (FILE_LIKE.test(pathname)) return NextResponse.next();
  // ...existing logic...
}
```

Notes:

- `proxy.ts` runs on the Node.js runtime in Next 16. `isAgentPath()` has no dependencies and works in both runtimes.
- `config.matcher`: leave it as it is. If the matcher already excludes some of these paths, the middleware simply does not run for them, which is also fine. If you prefer to exclude them in the matcher instead of in code, use a negative lookahead, for example
  `'/((?!_next|agent/v1(?:/|$)|mcp(?:/|$)|\\.well-known/(?:ard\\.json|api-catalog|mcp/)|llms\\.txt|llms-full\\.txt|ai\\.txt|openapi\\.json|api-catalog\\.json).*)'`, but keep the `isAgentPath()` check as well: it is the documented contract and the package's smoke test relies on it.
- Patch 1 (FILE_LIKE) needs patch 3c (validate `lang` in the layout). Without it, `/does-not-exist.json` would reach `app/[lang]/page.tsx` with `lang = "does-not-exist.json"`.
- `/agent/v1` and `/agent/v1/` are agent paths too. The package ships `app/agent/v1/route.ts`, which answers `GET /agent/v1` with a 308 redirect to `/agent/v1/index.json` (the linkset anchor). No `next.config` redirect is needed.

### Verify

```bash
for p in /llms.txt /llms-full.txt /ai.txt /openapi.json /api-catalog.json \
         /.well-known/api-catalog /.well-known/ard.json /.well-known/mcp/server-card.json \
         /mcp /agent/v1 /agent/v1/index.json /agent/v1/schema.json \
         /agent/v1/products.json /agent/v1/faq.json?lang=en; do
  printf '%-40s ' "$p"
  curl -s -o /dev/null -w '%{http_code} %{content_type}\n' "https://www.caspeco.com$p"
done
# Expect 200 and text/plain, application/json, application/linkset+json,
# application/vnd.oai.openapi+json or application/mcp-server-card+json. Never text/html.

curl -sI https://www.caspeco.com/.well-known/ard.json | grep -iE '^(x-matched-path|x-nextjs-rewritten-path)'
# Expect: X-Matched-Path: /.well-known/ard.json and NO X-Nextjs-Rewritten-Path header.

for p in /agent /en/agent /no/agent /fr/agent /frbg/agent /nl/agent; do
  printf '%-12s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{content_type}\n' "https://www.caspeco.com$p"
done
# Expect 200 text/html for all six.
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://www.caspeco.com/sv/agent
# Expect 301 https://www.caspeco.com/agent

curl -s -X POST https://www.caspeco.com/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' | head -c 300
# Expect a JSON-RPC result listing 14 tools.
```

The package's `tools/smoke-test.sh` / `smoke-test.ps1` run the full set.

---

## 2. BLOCKER: delete `public/llms.txt`

### Why

`https://www.caspeco.com/llms.txt` is a static file today (67 lines, English links only, `X-Matched-Path: /llms.txt`, `Etag` from the static file). The package serves `/llms.txt` from `app/llms.txt/route.ts` (six languages, generated from `agent-data`). Next.js refuses to build when a `public/` file and an app route resolve to the same path ("Conflicting public and page file").

### Where

`public/llms.txt`.

### Code

```bash
git rm public/llms.txt
```

### Verify

```bash
curl -s https://www.caspeco.com/llms.txt | head -5
# Expect "# Caspeco", a "> " summary line, and sections that link /, /en, /no, /fr, /frbg and /nl pages.
curl -s https://www.caspeco.com/llms.txt | grep -c 'https://www.caspeco.com/en/'   # > 0
curl -s https://www.caspeco.com/llms.txt | grep -c 'https://www.caspeco.com/nl/'   # > 0 (was 0)
```

---

## 3. HIGH: real 404 status instead of soft 404

### Why

Unknown URLs answer **200** with `<meta name="robots" content="noindex">` and `<title>Caspeco</title>`. The HTML shows the app **already calls `notFound()`**, but inside a Suspense boundary, after the 200 shell has been streamed:

```text
$ curl -s -o /dev/null -w '%{http_code}\n' https://www.caspeco.com/this-page-does-not-exist-xyz
200
$ curl -s https://www.caspeco.com/this-page-does-not-exist-xyz | grep -o '$RX("B:1","NEXT_HTTP_ERROR_FALLBACK;404")'
$RX("B:1","NEXT_HTTP_ERROR_FALLBACK;404")
```

`$RX("B:1", …)` is React reporting an error thrown inside Suspense boundary `B:1`. Once Next has flushed the first byte, the status can no longer change, so Next falls back to injecting `noindex`. Googlebot, GPTBot and Bingbot user agents get the same 200. Crawlers and agents treat these URLs as real pages, and every typo, stale link or probe (`/.env`, `/wp-login.php`) is a 200 HTML page.

### Where (likely)

- `app/[lang]/loading.tsx`, `app/[lang]/[slug]/loading.tsx`, `app/[lang]/[slug]/[...rest]/loading.tsx` (any of them wraps the page in Suspense), or a `<Suspense>` around `{children}` in `app/[lang]/layout.tsx` or a `template.tsx`.
- `app/[lang]/[slug]/page.tsx` and `app/[lang]/[slug]/[...rest]/page.tsx` (the lookup + `notFound()`).
- `app/[lang]/layout.tsx` (language validation).

### Code

**3a. Do the lookup and `notFound()` before any Suspense boundary.** Remove the `loading.tsx` files above or at these segments (or move them below the lookup), and do not wrap `{children}` in `<Suspense>` in the `[lang]` layout. Pages are ISR-cached, so the loading UI is rarely visible anyway. If a part of the page is slow, put the `<Suspense>` **inside** the page, after the lookup:

```tsx
// app/[lang]/[slug]/page.tsx (same pattern in [slug]/[...rest]/page.tsx)
import { cache, Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

type Params = { lang: string; slug: string };

// One WordPress lookup per request, shared by generateMetadata and the page.
// Replace getWpPageBySlug with the app's existing fetcher.
const getPage = cache(async (lang: string, slug: string) => getWpPageBySlug(lang, slug));

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { lang, slug } = await params;
  const page = await getPage(lang, slug);
  if (!page) notFound();
  return { /* existing metadata, plus patch 8 alternates */ };
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { lang, slug } = await params;
  const page = await getPage(lang, slug);
  if (!page) notFound();               // thrown before any Suspense: real 404 status

  return (
    <>
      <PageHeader page={page} />
      <Suspense fallback={null}>
        <SlowBlocks page={page} />      {/* optional streaming, only after the lookup */}
      </Suspense>
    </>
  );
}
```

For `[slug]/[...rest]` (articles, cases, partners: `/artiklar/<x>`, `/en/articles/<x>`, `/partner/<x>`, …) apply the same check to the combined path, and also call `notFound()` when `slug` is a known section but the child does not exist.

**3b. A branded 404 page** (if the app has none): `app/[lang]/not-found.tsx`.

```tsx
// app/[lang]/not-found.tsx — server component, rendered with status 404
import Link from 'next/link';
export default function NotFound() {
  return (
    <main>
      <h1>Sidan finns inte / Page not found</h1>
      <p><Link href="/">caspeco.com</Link></p>
    </main>
  );
}
```

**3c. Reject unknown languages in the `[lang]` layout** (needed by patch 1's FILE_LIKE rule and for `/.well-known/<unknown>`):

```tsx
// app/[lang]/layout.tsx (excerpt)
import { notFound } from 'next/navigation';
import { isLang } from '@/lib/agent/i18n';   // accepts sv | en | no | fr | frbg | nl

export default async function LangLayout({ children, params }: {
  children: React.ReactNode; params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  // ...existing layout (see patches 5, 9, 10)...
}
```

Do **not** use `dynamicParams = false` in the `[lang]` layout for this: route segment config in a layout is inherited by child segments and would stop new WordPress slugs from rendering on demand. If `[lang]/layout.tsx` is the root layout (it renders `<html>`), a 404 thrown there is rendered by `app/global-not-found.tsx` (Next 16, or Next 15.4+ with `experimental.globalNotFound`); without that file Next shows its default 404 body. The **status is 404 in both cases**, which is what matters.

### Verify

```bash
for p in /this-page-does-not-exist-xyz /en/this-page-does-not-exist-xyz /artiklar/does-not-exist-xyz \
         /en/articles/does-not-exist-xyz /partner/does-not-exist-xyz /fr/assistant-daccueil \
         /no/artikler/caspeco-vs-munu /does-not-exist.json /.env /wp-login.php \
         /.well-known/does-not-exist /agent/v1/does-not-exist.json; do
  printf '%-45s ' "$p"; curl -s -o /dev/null -A 'Mozilla/5.0 (compatible; Googlebot/2.1)' -w '%{http_code}\n' "https://www.caspeco.com$p"
done
# Expect 404 for every line (the last one is the package's JSON 404 envelope).

# Real pages must stay 200:
for p in / /en /kontakt /en/contact-us /artiklar/hur-valjer-man-kassasystem /integrationer; do
  printf '%-45s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "https://www.caspeco.com$p"; done
```

---

## 4. HIGH: Vercel Firewall rules for the agent layer

### Why

AI agents and MCP clients are not browsers: they cannot solve a JavaScript challenge. Today no challenge is active (`GPTBot`, `ClaudeBot`, `curl` and an empty user agent all get 200 on `/llms.txt`, no `x-vercel-mitigated` header). The risk is that someone later switches on Bot Protection "Challenge", the AI Bots managed ruleset or Attack Challenge Mode, which would silently cut off every agent. The new `POST /agent/v1/demo-request.json` also needs an edge rate limit in front of the application-level one.

Vercel evaluates the firewall in this order: system bypass, system mitigations, **Attack Challenge Mode**, IP blocks, **custom rules** (in list order), **managed rulesets** (Bot Protection, AI Bots, OWASP). A custom rule with action **Bypass** therefore exempts matching requests from the managed rulesets, but **not** from Attack Challenge Mode.

### Where

Vercel dashboard → Project → Firewall → Configure (or `vercel firewall …` CLI). Custom rules cannot be expressed with `bypass` or `rate_limit` in `vercel.json` (it only supports `challenge` and `deny`), so use the dashboard, CLI or API. Publish after editing.

### Rules (in this order)

**Rule A: "Agent demo request rate limit"** (must come before rule B, because a Bypass rule stops further custom-rule evaluation)

| Field | Value |
|---|---|
| If | Request Path **equals** `/agent/v1/demo-request.json` **AND** Method **equals** `POST` |
| Then | Rate limit: Fixed window, **60 s**, **5 requests**, key **IP address**, action **Deny** (429) |

**Rule B: "Agent layer bypass"** (action **Bypass**), conditions joined with OR:

| Condition |
|---|
| Request Path **starts with** `/agent/v1/` |
| Request Path **equals** `/mcp` |
| Request Path **starts with** `/mcp/` |
| Request Path **starts with** `/.well-known/` |
| Request Path **equals** `/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/openapi.json`, `/api-catalog.json`, `/robots.txt`, `/sitemap.xml` |

**Optional Rule C: "MCP rate limit"**: Path equals `/mcp` AND Method equals `POST` → rate limit 60 s / 300 requests / IP / Deny. Place it before rule B.

**Managed rulesets and modes**

- **AI Bots** managed ruleset: keep **Off** or **Log**. Deny would contradict robots.txt, which allows retrieval and search bots such as OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User and PerplexityBot (training crawlers are disallowed in robots.txt itself).
- **Bot Protection**: Log or Challenge is fine for pages; rule B keeps the agent paths reachable.
- **Attack Challenge Mode**: only during an actual attack, then switch it off again. While on, it challenges the agent endpoints too (it runs before custom rules).

CLI sketch (check flag names with `vercel firewall rules add --help` for your CLI version; conditions use the JSON format shown in Vercel's docs):

```bash
vercel firewall rules add --name "Agent demo request rate limit" \
  --condition '{"type":"path","op":"eq","value":"/agent/v1/demo-request.json"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action rate_limit --rate-limit-window 60s --rate-limit-requests 5 \
  --rate-limit-keys ip --rate-limit-action deny
vercel firewall rules add --name "Agent layer bypass" \
  --condition '{"type":"path","op":"pre","value":"/agent/v1/"}' --or \
  --condition '{"type":"path","op":"eq","value":"/mcp"}' --or \
  --condition '{"type":"path","op":"pre","value":"/mcp/"}' --or \
  --condition '{"type":"path","op":"pre","value":"/.well-known/"}' --or \
  --condition '{"type":"path","op":"eq","value":"/llms.txt"}' \
  --action bypass
vercel firewall publish
```

### Verify

```bash
# No challenge for non-browser clients:
for ua in 'curl/8.0' 'python-requests/2.32' 'GPTBot/1.3' 'ClaudeBot/1.0' ''; do
  curl -s -o /dev/null -A "$ua" -w "%{http_code} " https://www.caspeco.com/.well-known/ard.json
  curl -sI -A "$ua" https://www.caspeco.com/.well-known/ard.json | grep -i '^x-vercel-mitigated' ; echo
done
# Expect 200 and no x-vercel-mitigated header.

# Rate limit (sends invalid bodies: no lead is created; expect 400/403 five times, then 429):
for i in 1 2 3 4 5 6; do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://www.caspeco.com/agent/v1/demo-request.json \
    -H 'Content-Type: application/json' -d '{}'
done
```

---

## 5. HIGH: discovery `<link>` tags in the root layout

### Why

The home page `<head>` has only `<link rel="canonical">`. Lighthouse's `ard-schema` audit looks for `/.well-known/ard.json` **or** `<link rel="ard">`; agents and RFC 9727 clients look for `rel="api-catalog"`; `rel="service-desc"` points to the OpenAPI description; `rel="alternate" type="text/plain"` advertises llms.txt. The site already sends an HTTP `Link` header with `rel="sitemap"` and `rel="robots"` on HTML pages (probably `next.config` `headers()`), so the pattern exists.

### Where

The root layout: `app/[lang]/layout.tsx` (it renders `<html lang>`, which varies per language, so it is the root layout). If the app also has `app/layout.tsx`, put the tags there.

### Code

Use JSX `<link>` elements, not the Metadata API: `metadata.alternates` set by a page **replaces** the layout's `alternates` object, so a layout-level `alternates.types` would disappear on every page that sets a canonical.

```tsx
// app/[lang]/layout.tsx (excerpt, together with patches 3c, 9 and 10)
import { URLS, absUrl } from '@/lib/agent/config';

// Do not import ARD_URL from lib/agent/ard.ts here: that module pulls in mcp-tools (zod, demo-request)
// and would add them to every page bundle. config.ts has no dependencies.
const ARD_URL = absUrl('/.well-known/ard.json');

// inside the returned JSX:
<html lang={/* patch 9 */}>
  <head>
    <link rel="ard" href={ARD_URL} type="application/json" />
    <link rel="api-catalog" href={URLS.wellKnownApiCatalog} type="application/linkset+json" />
    <link rel="service-desc" href={URLS.openapi} type="application/vnd.oai.openapi+json;version=3.1" />
    <link rel="alternate" type="text/plain" href={URLS.llmsTxt} title="llms.txt" />
    {/* patch 10: Organization + WebSite JSON-LD */}
  </head>
  <body>{children}</body>
</html>
```

Optional, the same for HTTP clients that do not parse HTML: extend the existing `Link` header in `next.config` `headers()` (keep the `sitemap` and `robots` entries that are already there):

```ts
// next.config.ts (excerpt)
async headers() {
  return [
    {
      source: '/((?!agent/v1/|mcp|\\.well-known/|_next/).*)',
      headers: [{
        key: 'Link',
        value: [
          '<https://www.caspeco.com/sitemap.xml>; rel="sitemap"',
          '<https://www.caspeco.com/robots.txt>; rel="robots"',
          '<https://www.caspeco.com/.well-known/api-catalog>; rel="api-catalog"',
          '<https://www.caspeco.com/openapi.json>; rel="service-desc"',
          '<https://www.caspeco.com/llms.txt>; rel="alternate"; type="text/plain"',
        ].join(', '),
      }],
    },
  ];
}
```

### Verify

```bash
curl -s https://www.caspeco.com/ | grep -oE '<link rel="(ard|api-catalog|service-desc|alternate)"[^>]*>'
curl -s https://www.caspeco.com/en/contact-us | grep -c 'rel="ard"'      # 1 on every page
curl -sI https://www.caspeco.com/ | grep -i '^link'
```

Then rerun PageSpeed Insights: Agentic Browsing should be 4/4 (`ard-schema` passes).

---

## 6. HIGH: robots.txt — no training crawlers, signal in every group

### Why

The live file allows named AI crawlers in their own groups (Anthropic, OpenAI, Google, Perplexity, Microsoft, Apple, Others) and puts `Content-Signal: ai-train=no, search=yes, ai-input=yes` **only** in the `User-agent: *` group. A crawler obeys the most specific group that names it, so GPTBot, CCBot, Google-Extended, Applebot-Extended and the rest never see the signal, and the explicit `Allow: /` in their groups opts them **in**. That contradicts Caspeco's decision (research/PLAN.md): **no training**, `/ai.txt` says `Allow-Training: no`. Search, retrieval (ai-input) and citation stay allowed. Named groups also do not inherit `Disallow: /api/` from `*` (review findings R-02 and R-23). There are also no pointers to the machine-readable resources.

The target file therefore does two things:

- `Disallow: /` for the training crawlers: **GPTBot, ClaudeBot, anthropic-ai, Claude-Web, CCBot, Google-Extended, Applebot-Extended, Meta-ExternalAgent**. This is the only reliable control; `Content-Signal` is a declaration, not access control.
- Keeps the retrieval, search and user-triggered bots allowed: OAI-SearchBot, ChatGPT-User, PerplexityBot, Perplexity-User, Claude-SearchBot, Claude-User, Bingbot, Applebot and the others in the file.

Every group keeps the `Content-Signal` line. Every named group that allows crawling also gets `Disallow: /api/` (agent endpoints are not under `/api/`).

### Where

The file that produces `/robots.txt`. The live response (`Content-Disposition: inline; filename="robots.txt"`, comment lines, a `Content-Signal` directive) cannot come from `app/robots.ts` (`MetadataRoute.Robots` emits neither comments nor custom directives). **Edit your robots.txt source: a static `public/robots.txt` or a route handler such as `app/robots.txt/route.ts`; it is not necessarily `app/robots.ts`.** If it really is `app/robots.ts`, replace it with a route handler that returns the text below (`Content-Type: text/plain; charset=utf-8`). The package's `robots-addition.txt` lists the same additions line by line.

### Code (full target file)

```text
# Caspeco robots.txt
# AI policy: search indexing, retrieval/grounding (ai-input) and citation are allowed; training is not.
# Training crawlers (GPTBot, ClaudeBot, anthropic-ai, Claude-Web, CCBot, Google-Extended, Applebot-Extended, Meta-ExternalAgent) are disallowed.
# Content-Signal: https://contentsignals.org/  (also stated in https://www.caspeco.com/ai.txt)
#
# Machine-readable resources for AI agents:
# LLM-Text: https://www.caspeco.com/llms.txt
# LLM-Full: https://www.caspeco.com/llms-full.txt
# AI-Policy: https://www.caspeco.com/ai.txt
# API-Catalog: https://www.caspeco.com/.well-known/api-catalog
# ARD: https://www.caspeco.com/.well-known/ard.json
# OpenAPI: https://www.caspeco.com/openapi.json
# MCP: https://www.caspeco.com/mcp
# Agent page: https://www.caspeco.com/agent

# AI training crawlers: not allowed
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: anthropic-ai
User-agent: Claude-Web
User-agent: CCBot
User-agent: Google-Extended
User-agent: Applebot-Extended
User-agent: Meta-ExternalAgent
Content-Signal: search=yes, ai-input=yes, ai-train=no
Disallow: /

# Anthropic (Claude) search and user-triggered retrieval
User-agent: Claude-User
User-agent: Claude-SearchBot
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# OpenAI search and user-triggered retrieval (ChatGPT)
User-agent: ChatGPT-User
User-agent: OAI-SearchBot
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# Google (other Google crawlers; Google Search itself uses Googlebot)
User-agent: GoogleOther
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# Perplexity
User-agent: PerplexityBot
User-agent: Perplexity-User
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# Microsoft (Copilot / Bing)
User-agent: Bingbot
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# Apple (Siri, Spotlight, Safari)
User-agent: Applebot
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# Others
User-agent: Cohere-ai
User-agent: FacebookBot
User-agent: MistralAI-User
User-agent: Amazonbot
User-agent: DeepseekBot
User-agent: YouBot
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

# All other crawlers
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no
Allow: /
Disallow: /api/

Sitemap: https://www.caspeco.com/sitemap.xml
```

Rules:

- Never add `Disallow` for `/agent/`, `/agent/v1/`, `/mcp`, `/.well-known/` or the `.txt`/`.json` discovery files.
- Agent endpoints are deliberately not under `/api/` (which every named group and `*` disallow).
- Optional extra user agents: `Meta-ExternalFetcher`, `DuckAssistBot` (add them to the "Others" group).
- If the live file has crawlers that are not in this list, give each its own group or add it to the group that matches its purpose, with the same `Content-Signal` line and `Disallow: /api/`.

Decision notes for Caspeco:

- **Google-Extended.** Disallowing it does **not** affect Google Search or AI Overviews: those use Googlebot, which is not restricted. It may reduce grounding in Gemini apps. Caspeco can revisit this: moving `Google-Extended` into the Anthropic-style allow group is a one-line change.
- **ClaudeBot, anthropic-ai, Claude-Web and Meta-ExternalAgent** are training crawlers, so they are in the disallow group too, consistent with `Allow-Training: no`. `Claude-SearchBot`, `Claude-User`, `ChatGPT-User`, `OAI-SearchBot` and `Perplexity-User` are retrieval bots and must stay allowed.
- Training-crawler decisions are Caspeco's. The agent layer works the same either way.

### Verify

```bash
curl -s https://www.caspeco.com/robots.txt | grep -c '^Content-Signal: search=yes, ai-input=yes, ai-train=no'   # 9 (one per group)
curl -s https://www.caspeco.com/robots.txt | grep -c '^User-agent:'                                            # 24
curl -s https://www.caspeco.com/robots.txt | grep -E '^Disallow' | sort | uniq -c                               # 1x "Disallow: /", 8x "Disallow: /api/"
curl -s https://www.caspeco.com/robots.txt | grep -B10 '^Disallow: /$' | grep '^User-agent:'                     # the 8 training crawlers only (GPTBot ... Meta-ExternalAgent)
```

---

## 7. HIGH: FAQ answers in the initial HTML; clean FAQPage JSON-LD

### Why

130 pages carry FAQPage JSON-LD with 1,044 questions. The answers exist only in the JSON-LD and the RSC payload, not in the visible HTML, because the accordion renders an answer only after a click. On the home page all 6 questions are in the HTML and 0 of 6 answers; the Booking product page shows "Kan Bokning kopplas ihop med Caspeco Kassa?" without its answer. ChatGPT reported exactly this on 2026-12-02 (FAQ extraction returned questions without answers on the Booking page and the English Help Center). Google also expects FAQ structured data to match visible content.

31 pages have HTML entities in the JSON-LD text (61 occurrences, 28 of them `&#8217;`, for example "isn&#8217;t" on `/en`). JSON-LD is JSON, not HTML: the entities reach agents literally.

### Where (likely)

The FAQ block component used by WordPress flexible-content / ACF FAQ sections (a client component with `useState` or `aria-expanded`), and the code that builds the FAQPage JSON-LD for the same block.

### Code

**Option A (recommended): native `<details>`**, a server component with no JavaScript. `name` makes the group exclusive (one open at a time) in current Chrome, Edge, Safari and Firefox.

```tsx
// components/faq/FaqList.tsx — server component
type FaqItem = { question: string; answerHtml: string };

export function FaqList({ items, group }: { items: FaqItem[]; group: string }) {
  return (
    <div className="faq">
      {items.map((it, i) => (
        <details key={i} name={`faq-${group}`} className="faq-item">
          <summary className="faq-question">{it.question}</summary>
          <div className="faq-answer" dangerouslySetInnerHTML={{ __html: it.answerHtml }} />
        </details>
      ))}
    </div>
  );
}
```

```css
/* keep the existing look; the marker and animation are cosmetic */
.faq-item > summary { cursor: pointer; list-style: none; }
.faq-item > summary::-webkit-details-marker { display: none; }
```

**Option B: keep the existing client accordion**, but always render every answer and toggle visibility only:

```tsx
// inside the existing 'use client' accordion
<div
  id={`faq-answer-${i}`}
  role="region"
  // React 19 accepts hidden="until-found": the text stays in the HTML and find-in-page can open it.
  // On React 18 use hidden={!open} or a CSS class instead; either way the answer is in the server HTML.
  {...(open ? {} : { hidden: 'until-found' as unknown as boolean })}
  dangerouslySetInnerHTML={{ __html: item.answerHtml }}
/>
```

Replace any `{open && <Answer />}` with the always-rendered element above. The answer must be in the server-rendered HTML, not only in the RSC payload.

**JSON-LD text cleanup** (same FAQ data source):

```ts
// lib/decode-entities.ts — no dependencies
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
};
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}
/** Plain text for JSON-LD: strip tags first, then decode, then collapse whitespace. */
export function toPlainText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
```

```tsx
import { toPlainText } from '@/lib/decode-entities';
import { jsonLdString } from '@/lib/agent/site-jsonld';   // package helper: escapes "<"

const faqLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map((it) => ({
    '@type': 'Question',
    name: toPlainText(it.question),
    acceptedAnswer: { '@type': 'Answer', text: toPlainText(it.answerHtml) },
  })),
};
<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(faqLd) }} />
```

Always serialize JSON-LD with `jsonLdString()` (or an equivalent that escapes `<`), never with a bare `JSON.stringify`, now that decoded text can contain `<`.

### Verify

```bash
# Answer text must be in the HTML outside <script>:
curl -s https://www.caspeco.com/produkt/bokningssystem-for-restaurang-hotell-och-barer \
  | sed 's/<script[^>]*>.*<\/script>//g' | grep -c 'bokningsuppgifter, menyval och betalningar'   # >= 1 (was 0)
curl -s https://www.caspeco.com/ | sed 's/<script[^>]*>.*<\/script>//g' | grep -c 'kvarterskaf'      # >= 1 (was 0)

# No entities left in JSON-LD:
curl -s https://www.caspeco.com/en | grep -o '<script type="application/ld+json">[^<]*' | grep -cE '&#[0-9]+;|&[a-z]+;'   # 0 (was > 0)
```

Re-ask ChatGPT the 2026-12-02 question for the Booking page and the English Help Center and confirm question and answer come back together.

---

## 8. HIGH: hreflang alternates (pages and sitemap)

### Why

0 of 653 pages have `<link rel="alternate" hreflang>`, and the sitemap has 0 `xhtml:link` entries. The site has six language versions (sv 196, en 150, no 142, fr 56, frbg 54, nl 55 URLs) and 270 translation groups (45 complete in all six languages). The translation map already exists: every page's RSC payload passes `altLangUrls` to the header/language switcher, for example on `/about-us`:

```json
"altLangUrls":{"en":"/en/about-us","no":"/no/about-us","fr":"/fr/story","nl":"/nl/story","frbg":"/frbg/a-propos-de-nous"}
```

Careful: pages also carry a second, generic `altLangUrls` that points every language to its home page (`{"en":"/en","no":"/no",…}`). That is a switcher fallback, not a translation, and must not become hreflang.

### Where

- `generateMetadata` of `app/[lang]/page.tsx`, `app/[lang]/[slug]/page.tsx`, `app/[lang]/[slug]/[...rest]/page.tsx` (where the page's own `altLangUrls` is computed for the header).
- `app/sitemap.ts` (the sitemap is ISR-generated: `X-Vercel-Cache: STALE` on `/sitemap.xml`).

### Code

```ts
// lib/hreflang.ts
import { absUrl } from '@/lib/agent/config';
import { BCP47, isLang, localizePath, type Lang } from '@/lib/agent/i18n';

const isHome = (l: Lang, path: string) => path === localizePath(l, '/');

/**
 * hreflang map for Next's `alternates.languages`.
 * - `altLangUrls`: the page-specific translation map the language switcher already receives.
 * - Fallback links to another language's HOME are dropped (unless this page is a home page).
 * - x-default = Swedish version when it exists.
 */
export function hreflangLanguages(
  current: Lang,
  currentPath: string,
  altLangUrls: Partial<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = { [BCP47[current]]: absUrl(currentPath) };
  for (const [l, path] of Object.entries(altLangUrls)) {
    if (!isLang(l) || l === current || !path) continue;
    if (isHome(l, path) && !isHome(current, currentPath)) continue;
    out[BCP47[l]] = absUrl(path);
  }
  const sv = out[BCP47.sv];
  if (sv) out['x-default'] = sv;
  return out;
}
```

```ts
// in generateMetadata (page), after the patch 3 lookup:
const path = /* public path of this page, e.g. '/en/about-us' or '/about-us' for sv */;
const alt = await getAltLangUrls(lang, slug);   // the same cached function the header uses
return {
  // ...existing title/description...
  alternates: {
    canonical: absUrl(path),                      // keep the canonical: this object replaces the parent's
    languages: hreflangLanguages(lang as Lang, path, alt),
  },
};
```

Wrap the translation lookup in `React.cache()` so the header and `generateMetadata` share it.

Sitemap:

```ts
// app/sitemap.ts (excerpt): add alternates to each entry
import type { MetadataRoute } from 'next';
import { hreflangLanguages } from '@/lib/hreflang';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await getSitemapEntries();     // existing WP query
  return entries.map((e) => ({
    url: e.url,
    lastModified: e.lastModified,
    changeFrequency: e.changeFrequency,
    priority: e.priority,
    alternates: { languages: hreflangLanguages(e.lang, e.path, e.altLangUrls) },
  }));
}
```

Next writes `xmlns:xhtml` and one `<xhtml:link rel="alternate" hreflang="…" href="…"/>` per language.

Rules: every alternate must be a 200, indexable, canonical URL and the relation must be reciprocal. The 8 broken switcher links of patch 13 must be fixed first (or filtered out by checking each target against the sitemap URL set).

### Verify

```bash
curl -s https://www.caspeco.com/about-us | grep -oE '<link rel="alternate" hreflang="[^"]+" href="[^"]+"'
# Expect sv-SE /about-us, en /en/about-us, nb-NO /no/about-us, fr-FR /fr/story, fr-BE /frbg/a-propos-de-nous,
# nl /nl/story, x-default /about-us
curl -s https://www.caspeco.com/en/about-us | grep -c 'hreflang="sv-SE" href="https://www.caspeco.com/about-us"'   # 1 (reciprocal)
curl -s https://www.caspeco.com/sitemap.xml | grep -c 'xhtml:link'                                                 # > 0 (was 0)
curl -s https://www.caspeco.com/en/softpos | grep -c 'hreflang="nl" href="https://www.caspeco.com/nl"'             # 0 (no home fallbacks)
```

---

## 9. MEDIUM: `<html lang>` as BCP 47

### Why

`<html lang>` uses the site's path codes: `sv`, `en`, `no`, `fr`, `frbg`, `nl`. `frbg` (54 pages) is not a valid language tag; screen readers, translation tools and Lighthouse `html-lang-valid` reject it. `no` is valid but `nb-NO` is more precise (the site is Bokmål).

### Where

`app/[lang]/layout.tsx`.

### Code

```tsx
import { BCP47, isLang } from '@/lib/agent/i18n';
// sv -> sv-SE, en -> en, no -> nb-NO, fr -> fr-FR, frbg -> fr-BE, nl -> nl

const { lang } = await params;
if (!isLang(lang)) notFound();          // patch 3c
return <html lang={BCP47[lang]}> ... </html>;
```

Optional: `openGraph.locale` (`sv_SE`, `en_GB`/`en_US`, `nb_NO`, `fr_FR`, `fr_BE`, `nl_NL`) in the same layout's metadata.

### Verify

```bash
for l in '' en no fr frbg nl; do printf '/%-5s ' "$l"; curl -s "https://www.caspeco.com/$l" | grep -oE '<html lang="[^"]*"'; done
# Expect sv-SE, en, nb-NO, fr-FR, fr-BE, nl
```

---

## 10. MEDIUM: Organization, WebSite and Article JSON-LD

### Why

The only structured data on the site is FAQPage (130 pages). There is no Organization or WebSite node anywhere, so agents cannot tie caspeco.com to "Caspeco AB", its logo, contact points and social profiles. Articles (179 in the inventory) have `og:type=article` but no Article JSON-LD and no machine-readable publish date; only 15 articles show a date at all.

### Where

- `app/[lang]/layout.tsx` (Organization + WebSite, every page).
- The article template (likely `app/[lang]/[slug]/[...rest]/page.tsx` when `slug` is `artiklar`/`articles`/`artikler`/`artikelen`).

### Code

The package ships `lib/agent/site-jsonld.ts`. The agent page uses the same builders, so the site-wide JSON-LD and the agent page describe the same entities (`ORGANIZATION_ID`, `WEBSITE_ID`). Import it in the layout and render the graph:

```tsx
// app/[lang]/layout.tsx (excerpt)
import { buildSiteJsonLd, jsonLdString } from '@/lib/agent/site-jsonld';

// in <head> (or at the end of <body>), `lang` is the layout's validated language:
<script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(buildSiteJsonLd(lang)) }} />
```

`buildSiteJsonLd(lang = 'sv')` returns `{ '@context': 'https://schema.org', '@graph': [Organization, WebSite] }`. `buildOrganizationJsonLd(lang)` and `buildWebSiteJsonLd()` are exported separately if only one node is needed. The Organization carries the logo, `sameAs` profiles, the headquarters address and de-duplicated `ContactPoint`s (customer service, technical support, sales; 17 after de-duplication, down from 36).

**Why this is safe for the layout (review finding R-07).** `site-jsonld.ts` imports only `agent-data/company.json`, `config`, `i18n` and `types`. It does not import `lib/agent/data.ts`, so the root layout no longer pulls the whole dataset (products, FAQ, articles and so on) into every page's server function. Do not replace it with `getCompany` from `data.ts`. If Caspeco prefers no dependency from the layout on `agent-data` at all, inline the same values.

Article template:

```tsx
// article page (excerpt) — `post` is the WordPress post already fetched for the page
import { ORGANIZATION_ID, WEBSITE_ID, jsonLdString } from '@/lib/agent/site-jsonld';
import { absUrl } from '@/lib/agent/config';
import { BCP47 } from '@/lib/agent/i18n';
import { toPlainText } from '@/lib/decode-entities';          // patch 7 helper

const url = absUrl(publicPath);                       // e.g. https://www.caspeco.com/artiklar/hur-valjer-man-kassasystem
const iso = (gmt?: string) => (gmt ? `${gmt.replace(' ', 'T')}${gmt.endsWith('Z') ? '' : 'Z'}` : undefined);
// WP REST: date_gmt / modified_gmt have no "Z". WPGraphQL: dateGmt / modifiedGmt.

const articleLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  '@id': `${url}#article`,
  headline: toPlainText(post.title),                  // patch 7 helper
  description: metaDescription,
  ...(featuredImageUrl ? { image: [featuredImageUrl] } : {}),
  datePublished: iso(post.date_gmt),
  dateModified: iso(post.modified_gmt),
  inLanguage: BCP47[lang],
  mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  author: { '@id': ORGANIZATION_ID },                 // or a Person when the post names one
  publisher: { '@id': ORGANIZATION_ID },
  isPartOf: { '@id': WEBSITE_ID },
};

export async function generateMetadata(/* ... */): Promise<Metadata> {
  return {
    // ...
    openGraph: { type: 'article', publishedTime: iso(post.date_gmt), modifiedTime: iso(post.modified_gmt) },
  };
}

// visible date (all articles, not only 15):
<time dateTime={iso(post.date_gmt)}>{formatDate(post.date, lang)}</time>
```

### Verify

```bash
curl -s https://www.caspeco.com/ | grep -o '"@type":"Organization"' | head -1
curl -s https://www.caspeco.com/en/contact-us | grep -c '"@id":"https://www.caspeco.com/#organization"'   # >= 1
curl -s https://www.caspeco.com/artiklar/hur-valjer-man-kassasystem | grep -oE '"datePublished":"[^"]+"'
```

Validate one home page and one article with https://validator.schema.org/ and Google's Rich Results Test.

---

## 11. MEDIUM: six `/agent` URLs in the sitemap

### Why

The agent pages are new and linked only from discovery files. Listing them in the sitemap (with hreflang alternates) gets them crawled.

### Where

`app/sitemap.ts`.

### Code

```ts
import { AGENT_PAGE_URLS, DATASET } from '@/lib/agent/config';
import { BCP47, LANGS, X_DEFAULT_LANG } from '@/lib/agent/i18n';

const agentLanguages = {
  ...Object.fromEntries(LANGS.map((l) => [BCP47[l], AGENT_PAGE_URLS[l]])),
  'x-default': AGENT_PAGE_URLS[X_DEFAULT_LANG],
};
const agentEntries: MetadataRoute.Sitemap = LANGS.map((l) => ({
  url: AGENT_PAGE_URLS[l],                        // https://www.caspeco.com/agent, /en/agent, /no/agent, ...
  lastModified: new Date(DATASET.dateModified),
  changeFrequency: 'weekly',
  priority: 0.5,
  alternates: { languages: agentLanguages },
}));

// return [...existingEntries, ...agentEntries];
```

### Verify

```bash
curl -s https://www.caspeco.com/sitemap.xml | grep -cE '<loc>https://www.caspeco.com(/(en|no|fr|frbg|nl))?/agent</loc>'   # 6
curl -s https://www.caspeco.com/sitemap.xml | grep -c '<url>'                                                          # 653 + 6 (minus pages removed by patch 13)
```

---

## 12. MEDIUM: link the developer portal from the Integrations pages

### Why

https://developers.caspeco.se documents the Booking, Analytics and Payment APIs (docs.caspeco.com 308-redirects there), but none of the six Integrations pages links it (0 links on `/integrationer`, `/en/integrations`, `/no/integrationer`, `/fr/integrations`, `/frbg/integrations`, `/nl/integraties`). ChatGPT's third recommendation on 2026-12-02 was this link.

### Where

WordPress content of the six Integrations pages (a text/CTA block), or the Next.js Integrations template if the page is rendered from structured fields.

### Code (copy per language; have a native speaker review)

| Page | Text | Link |
|---|---|---|
| `/integrationer` | Bygger du en egen integration? Caspecos API-dokumentation (Booking, Analytics och Payment, kräver autentisering) finns på developers.caspeco.se. | `https://developers.caspeco.se` |
| `/en/integrations` | Building your own integration? Caspeco's API documentation (Booking, Analytics and Payment APIs; authentication required) is at developers.caspeco.se. | same |
| `/no/integrationer` | Vil du bygge en egen integrasjon? Caspecos API-dokumentasjon (Booking, Analytics og Payment; krever autentisering) finner du på developers.caspeco.se. | same |
| `/fr/integrations`, `/frbg/integrations` | Vous développez votre propre intégration ? La documentation des API Caspeco (Booking, Analytics et Payment ; authentification requise) est disponible sur developers.caspeco.se. | same |
| `/nl/integraties` | Bouwt u zelf een integratie? De API-documentatie van Caspeco (Booking, Analytics en Payment; authenticatie vereist) staat op developers.caspeco.se. | same |

Use a plain followed link (no `rel="nofollow"`); it is Caspeco's own portal. Optional: the same link in the footer next to "Support".

### Verify

```bash
for p in /integrationer /en/integrations /no/integrationer /fr/integrations /frbg/integrations /nl/integraties; do
  printf '%-22s ' "$p"; curl -s "https://www.caspeco.com$p" | grep -c 'href="https://developers.caspeco.se'; done
# Expect >= 1 on each
```

---

## 13. MEDIUM: broken internal link, broken switcher alternates, `-2`/`-2-2` duplicates

### Why and what

**13a. Swedish home page "Se alla integrationer" button** links `/integrations`, which 301-redirects to `/integrationer`. Every crawl of the home page costs a redirect hop.

- Where: the button URL field of that block in WordPress (home page, sv).
- Fix: change the link to `/integrationer`.
- Verify: `curl -s https://www.caspeco.com/ | grep -c 'href="/integrations"'` → `0`.

**13b. 8 translation groups whose language switcher points at a URL that does not exist.** All of them return a soft 404 today (404 after patch 3), and patch 8 would turn them into broken hreflang.

| Group | Page(s) | Switcher points to | Status today | Fix in WordPress (translation plugin) |
|---|---|---|---|---|
| g0003 | `/gastassistent`, `/en/guest-assistant`, `/no/gjesteassistent`, `/frbg/assistant-accueil`, `/nl/gastassitent` | `/fr/assistant-daccueil` | 200 noindex (soft 404) | Remove the fr link, or publish the French page |
| g0040 | `/en/document`, `/no/dokument` | `/dokument` | 301 → `/gdpr` | Link the sv translation to `/gdpr` |
| g0144 | `/nl/case/noema-2` | `/case/blackstone-2__trashed` | 200 noindex | Trashed post: remove the link (and see 13c) |
| g0154 | `/artiklar/jamforelse-caspeco-och-yabie` (+en, frbg, nl) | `/no/artikler/caspeco-vs-yabie` | 200 noindex | Remove the no link, or publish the Norwegian article |
| g0157 | `/artiklar/caspeco-jamforelse-munu`, `/en/articles/caspeco-jamforelse-munu` | `/no/artikler/caspeco-vs-munu` | 200 noindex | Same |
| g0160 | `/artiklar/sa-forenklar-du-personaladministrationen-pa-din-restaurang-hotell-eller-cafe` (+fr, frbg, nl) | `/no/artikler/forenkle-personaladministrasjonen-restaurant-hotell-kafe` | 200 noindex | Same |
| g0171 | `/artiklar/modernt-kassasystem-for-restaurang`, `/no/artikler/moderne-kassesystem-for-restaurant` | `/en/articles/modernt-kassasystem-for-restaurang` | 200 noindex | Remove the en link, or publish the English article |
| g0208 | `/no/artikler/filmstaden-qr-bestallningar` | `/artiklar/filmstaden-qr-bestallningar1-2` | 200 noindex | Link the correct sv article or remove |

**13c. `-2` / `-2-2` duplicate slugs (9 in the sitemap).** WordPress appends `-2` when a slug is still held by another post, often one in the Trash. Several of these are now the only live version, with the clean slug 301-redirecting **to** the suffixed one.

| URL in sitemap | Clean slug today | Suggested fix |
|---|---|---|
| `/en/mobile-pos-2-2` (title in Swedish: "Mobilt kassasystem - Pay at table") | `/en/mobile-pos` 301 → `-2-2` | Free the slug (empty Trash), rename to `mobile-pos`, reverse the redirect (`-2-2` → clean), fix the English title |
| `/no/pay-at-table-mobilt-kassesystem-2-2` | `/no/pay-at-table-mobilt-kassesystem` 301 → `-2-2` | Same |
| `/artiklar/artificiell-intelligens-ai-hjalper-sanka-personalkostnader-genom-att-forutse-efterfragan-2` | clean slug 301 → `-2` | Same |
| `/nl/artikelen/caspeco-vs-lightspeed-2` | clean slug is a soft 404 | Rename to the clean slug, 301 `-2` → clean |
| `/en/partner-category/inversion-2` | clean slug is a soft 404 | Same (taxonomy term slug) |
| `/no/partner-category/pos-til-analyse-2` | clean slug is a soft 404 | Same |
| `/partner/deliverect-leverans-2` | `/partner/deliverect-leverans` is live (200) | Duplicate: unpublish `-2`, 301 `-2` → clean |
| `/no/partner/deliverect-leveranse-2` | `/no/partner/deliverect-leveranse` is live (200) | Same |
| `/nl/case/noema-2` | `/nl/case/noema` is live (200) | Same; also fix 13b g0144 |

Confirm each with the content owner before unpublishing. Redirects go where `/integrations` → `/integrationer` lives today (served at the edge without `X-Matched-Path`, so most likely `next.config` `redirects()` or `vercel.json`):

```ts
// next.config.ts (excerpt)
async redirects() {
  return [
    // ...existing...
    { source: '/partner/deliverect-leverans-2', destination: '/partner/deliverect-leverans', permanent: true },
    { source: '/no/partner/deliverect-leveranse-2', destination: '/no/partner/deliverect-leveranse', permanent: true },
    { source: '/nl/case/noema-2', destination: '/nl/case/noema', permanent: true },
    // after the slug renames: '-2' / '-2-2' URL -> clean URL, and DELETE the old clean -> '-2-2' redirects
  ];
}
```

The package's agent data already excludes these URLs (`excluded: true` in `pages.json`).

**Verify**

```bash
for p in /en/mobile-pos-2-2 /no/pay-at-table-mobilt-kassesystem-2-2 /partner/deliverect-leverans-2 \
         /no/partner/deliverect-leveranse-2 /nl/case/noema-2 /nl/artikelen/caspeco-vs-lightspeed-2 \
         /en/partner-category/inversion-2 /no/partner-category/pos-til-analyse-2; do
  printf '%-48s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "https://www.caspeco.com$p"; done
# Expect 301 to the clean slug, and the clean slug 200.
curl -s https://www.caspeco.com/sitemap.xml | grep -cE -- '-2(-2)?</loc>'   # 0
```

---

## 14. MEDIUM: SEO hygiene

Counts from the 2026-12-02 harvest of all 653 sitemap URLs.

**14a. Several `<h1>` on 81 articles** (all 81 are articles; up to 7 per page; sv 27, en 11, no 12, fr 10, frbg 11, nl 10). Example `/artiklar/hur-valjer-man-kassasystem`: 6 `<h1>` (title plus every subheading). The WordPress post content uses Heading 1 for section headings.

- Where: the component that renders WP post HTML in the article template.
- Fix (renderer, covers all existing posts): demote headings in post content by one level when the page already renders the title as `<h1>`.

```ts
// before rendering post.content
const contentHtml = post.content
  .replace(/<h1(\s[^>]*)?>/gi, '<h2$1>')
  .replace(/<\/h1>/gi, '</h2>');
```

  (If the app uses `html-react-parser`, do the same in its `replace` callback.) Long term: editors use Heading 2 in WordPress.
- Verify: `curl -s https://www.caspeco.com/artiklar/hur-valjer-man-kassasystem | grep -c '<h1'` → `1`.

**14b. 62 pages without meta description** (71 in the harvest including 9 developer-portal pages): 44 partner-category pages, plus `/nl`, `/tack`, `/nyheter`, `/kundcase`, `/kontakt`, `/privacy-policy`, `/en/thank-you`, `/en/news`, `/en/case-studies`, `/en/about-us`, `/en/privacy-policy`, `/no/cookie`, `/fr/service-a-table-restaurant`, `/fr/integrations`, `/en/case/bake-me-up`, `/en/case/restauranthuset-fagerasen`, `/frbg/case/radisson-blu-trysil`, `/frbg/case/tres-bien-chez-le-galopin`.

- Fix: fill the SEO description in WordPress; in `generateMetadata` fall back to the excerpt or the first paragraph, trimmed to about 155 characters. Partner categories: a template sentence ("{Category}-integrationer för Caspeco …") is better than nothing.
- Verify: `curl -s https://www.caspeco.com/kontakt | grep -c '<meta name="description"'` → `1`.

**14c. `og:type=article` on all 653 pages.** Only articles are articles. Set `openGraph.type: 'website'` in the layout metadata and `'article'` only in the article template (patch 10).

**14d. Other findings for the content team** (no code change): 107 titles are shared by two or more pages (several are cross-language copies, for example "Accessories and specifications: Sunmi | Caspeco" on en, fr and frbg); 62 pages have fewer than 100 words; thank-you pages (`/tack`, `/en/thank-you`) should be `noindex` and left out of the sitemap.

**14e. Optional:** publish `/.well-known/security.txt` (RFC 9116) with a security contact. Today it is a 200 soft 404; patch 1 lets only the three agent paths under `/.well-known/` through, so `security.txt` is not covered by the agent bypass. It has a dot in its name, so the `FILE_LIKE` rule of patch 1 lets a file at `public/.well-known/security.txt` be served directly.

---

## 15. OPTIONAL: WebMCP tool for the demo request

### Why

PageSpeed's Agentic Browsing category has three **unscored** WebMCP audits (`webmcp-form-coverage`, `webmcp-registered-tools`, `webmcp-schema-validity`), all "not applicable" today. WebMCP lets an in-browser agent call a page-declared tool instead of clicking through the HubSpot form. It is a draft Web standard (Chrome early preview); check the current WebMCP explainer for the exact API before shipping. Not required for any score.

### Where

A small client component rendered on the six contact pages (`/kontakt`, `/en/contact-us`, `/no/kontakt`, `/fr/contactez-nous`, `/frbg/contact`, `/nl/contact`).

### Code (imperative registration, feature-detected; the tool calls the package's consent-gated endpoint)

```tsx
'use client';
import { useEffect } from 'react';

type ModelContext = { registerTool?: (tool: unknown) => unknown; unregisterTool?: (name: string) => void };

export function WebMcpDemoTool({ lang }: { lang: string }) {
  useEffect(() => {
    const mc = (navigator as Navigator & { modelContext?: ModelContext }).modelContext;
    if (!mc?.registerTool) return;
    mc.registerTool({
      name: 'request_caspeco_demo',
      description:
        'Send a demo request to Caspeco for the user. Only call this after the user explicitly asked to send it, ' +
        'and set user_authorized_submission to true. Body schema: https://www.caspeco.com/agent/v1/schema.json ($defs.DemoRequest).',
      inputSchema: {
        type: 'object',
        required: ['person', 'company', 'interest', 'agent_context'],
        properties: {
          person: { type: 'object', required: ['name', 'email'],
            properties: { name: { type: 'string' }, email: { type: 'string', format: 'email' }, phone: { type: 'string' } } },
          company: { type: 'object', required: ['name', 'country'],
            properties: { name: { type: 'string' }, country: { enum: ['SE', 'NO', 'FR', 'BE', 'NL', 'other'] } } },
          interest: { type: 'object', properties: { products: { type: 'array', items: { type: 'string' } },
            message: { type: 'string' }, preferred_language: { type: 'string', default: lang } } },
          agent_context: { type: 'object', required: ['user_authorized_submission'],
            properties: { user_authorized_submission: { const: true }, agent_name: { type: 'string' } } },
        },
      },
      async execute(input: unknown) {
        const res = await fetch('/agent/v1/demo-request.json', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
        });
        return { content: [{ type: 'text', text: await res.text() }] };
      },
    });
    return () => mc.unregisterTool?.('request_caspeco_demo');
  }, [lang]);
  return null;
}
```

Alternative (declarative): if Caspeco replaces the HubSpot embed with its own `<form>`, annotate it with the WebMCP form attributes (`toolname`, `tooldescription`, and per-field parameter descriptions in the current draft) so `webmcp-form-coverage` can see it. The HubSpot embed's markup is not under Caspeco's control.

### Verify

Rerun PageSpeed Insights: the three WebMCP audits move from "not applicable" to evaluated (still unscored). In Chrome with the WebMCP flag, the tool shows in the model-context inspector on `/kontakt`.

---

## Rollout order

1. Merge the package (`caspeco-api/**`), install the three dependencies (`caspeco-api/DEPENDENCIES.md`), set the env vars, apply **patches 1, 2, 3c** → deploy to a preview → run `tools/smoke-test.sh --base-url <preview-url>`.
2. Apply **4** (firewall) before or together with the production deploy.
3. **5, 6, 9, 11** (small, low risk) in the same release.
4. **3a/3b** (404s) and **7, 8, 10** in the next release; verify with the curl checks above and a fresh PageSpeed run.
5. **12, 13, 14** with the content team in WordPress. **15** only if Caspeco wants it.
