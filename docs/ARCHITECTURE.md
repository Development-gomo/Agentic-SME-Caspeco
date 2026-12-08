# Architecture: Caspeco agentic web layer

How requests from browsers and AI agents flow through caspeco.com once the package is deployed, how demo requests reach Caspeco, how agents discover the resources, and why the layer is a Next.js app (in its own Vercel project) rather than a WordPress plugin.

Related: [../DEPLOYMENT.md](../DEPLOYMENT.md) (setup, release, rollback), [CHANGES-TO-EXISTING-CODE.md](CHANGES-TO-EXISTING-CODE.md) (patches to the main site), [../caspeco-site/README.md](../caspeco-site/README.md) (main-site kit), [AUDIT-FINDINGS-2026-12-02.md](AUDIT-FINDINGS-2026-12-02.md) (evidence), `caspeco-api/DEPENDENCIES.md` (packages and env vars).

## 0. Two projects

| | Main project (www) | Agent project (`caspeco-agent`) |
|---|---|---|
| What | Caspeco's existing headless-WordPress Next.js site | The standalone Next.js 16 app in `caspeco-api/` (Root Directory `caspeco-api`) |
| Public host | `https://www.caspeco.com` | Its own Vercel production domain (`AGENT_ORIGIN`), **not** a public site: `robots.txt` is `Disallow: /`, no sitemap, unknown paths 404 |
| Serves | Everything else on caspeco.com | Six agent pages, `/agent/v1`, `/mcp`, discovery files, three agent `/.well-known` files, `/agent-static/*` |
| Changes for this layer | Kit `caspeco-site/agent-proxy.mjs`, `beforeFiles` rewrites, middleware passthrough, small patches (0 to 15) | none besides its own code |
| Secrets and env | only `AGENT_ORIGIN` | all `AGENT_*` variables, HMAC secret, store tokens |

Visitors only ever see `https://www.caspeco.com/...`. The app builds every absolute URL from the fixed `SITE_URL` in `lib/agent/config.ts`, never from the request host, so proxied responses never mention the agent project's domain.

## 1. Components

| Component | Runs on | Package files | Role |
|---|---|---|---|
| Vercel Edge + Firewall (main project) | Vercel | (dashboard config, patch 4) | TLS, CDN cache, WAF, rate limit on the demo POST, bypass of bot challenges for agent paths |
| Middleware / proxy (main project) | Vercel (Next.js) | Caspeco's `middleware.ts` / `proxy.ts` + `lib/agent-proxy.mjs` (copy of `caspeco-site/agent-proxy.mjs`) | `isAgentPath()` first (return `NextResponse.next()`), then the existing locale rewrite (`/x` → `/sv/x`). Needed because middleware runs before `beforeFiles` rewrites. Scope is narrow and equals the rewrite sources: the six agent pages, `/agent-static/*`, the discovery files, `/.well-known/ard.json`, `/.well-known/api-catalog`, `/.well-known/mcp/server-card.json`, `/mcp`, `/mcp/*`, `/agent/v1` and `/agent/v1/*`. Other `/.well-known/*` files keep their current handling |
| Rewrites (main project) | Vercel (Next.js `next.config`) | `agentRewrites()` from `caspeco-site/agent-proxy.mjs` | `beforeFiles` rewrites of exactly those 15 sources to `AGENT_ORIGIN` + the same path (patch 0). `/sv/agent` is not proxied: the main middleware 301s it to `/agent` |
| Edge + Firewall (agent project) | Vercel | (dashboard config) | CDN cache of the proxied responses, Bot Protection and AI Bots Off or Log; IP rate-limit rules only after the real-IP check |
| Layouts and config (agent project) | Next.js | `app/layout.tsx`, `app/[lang]/layout.tsx`, `app/not-found.tsx`, `next.config.mjs`, `public/robots.txt` | `<html lang>` (BCP 47), the four discovery `<link>` tags and `<main>` for the agent pages; `assetPrefix` `/agent-static`; `/sv/agent` 301 and `/agent` → `/sv/agent` rewrite; `Link` header on the six pages; own 404 page |
| Discovery routes | Next.js route handlers | `app/llms.txt`, `app/llms-full.txt`, `app/ai.txt`, `app/openapi.json`, `app/api-catalog.json`, `app/.well-known/{ard.json,api-catalog,mcp/server-card.json}` | Static (`force-static`), generated at build from config + data. The tool metadata they publish comes from the dependency-free `lib/agent/mcp-catalog.ts` |
| JSON API | Next.js route handlers | `app/agent/v1/**` | 13 GET collections, 3 item endpoints, 1 POST; read endpoints CORS `*`, the POST only `https://www.caspeco.com` (`Vary: Origin`); `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400`. `GET /agent/v1` (`app/agent/v1/route.ts`) answers 308 to `/agent/v1/index.json`. 4xx errors are cached `public, s-maxage=60`, 5xx `no-store` |
| MCP server | Next.js route handler, Node runtime | `app/mcp/route.ts`, `lib/agent/mcp-tools.ts` (runtime), `lib/agent/mcp-catalog.ts` (metadata) | `mcp-handler` 2.4, stateless Streamable HTTP, 14 tools, `maxDuration = 60` (region: the agent project's Vercel Function Region, an EU region per DEPLOYMENT.md). `mcp-catalog.ts` holds only tool names, titles, descriptions and kinds (no zod, no SDK, no demo-request logic), so `ard.ts`, `catalog.ts` and `/agent/v1/index.json` can list the tools without bundling the tool runtime. `mcp-tools.ts` re-exports the catalog. The server card is served only at `/.well-known/mcp/server-card.json` (the `/mcp/server-card` alias was removed) |
| Agent pages | Next.js server component | `app/[lang]/agent/**` | `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent`; no client components of its own (Next's runtime and chunks load from `/agent-static`); renders `<article id="agent-page">` inside the `<main>` of `app/[lang]/layout.tsx`; JSON-LD `@graph` at the end of the page. Section order and caps: see section 2a |
| Site JSON-LD | pure TypeScript | `lib/agent/site-jsonld.ts` | Organization + WebSite builders used by the agent page. The main site gets the same two nodes from the generated file `caspeco-site/site-jsonld.json` (`tools/export-site-jsonld.mjs`, patch 10), so it needs no copy of this code. Imports only `agent-data/company.json`, `config`, `i18n` and `types`, so it does not pull the whole dataset into the layout |
| Data layer | bundled into the functions | `lib/agent/data.ts`, `lib/agent/i18n.ts`, `lib/agent/config.ts` (single source for URLs, env var names and `DATASET` date/version) | Typed loader; language flattening, fallbacks, search, pagination |
| Agent data | JSON in the repo | `caspeco-api/agent-data/*.json` | Single source of truth (company, products, solutions, industries, integrations, cases, articles, FAQ, support, pages, OpenAPI); every claim has a `source` URL |
| Demo request | Next.js + WordPress | `lib/agent/demo-request.ts`, `schemas.ts`, `rate-limit.ts`, `hubspot.ts`; `caspeco-agent-leads/` | Consent gate → validation → rate limit → HMAC-signed forward → `wp_mail` (+ optional HubSpot) |
| WordPress (headless) | Caspeco's WP host | plugin `caspeco-agent-leads` | Existing CMS for pages; the plugin only receives signed leads and emails them |

## 2. Request flow

```mermaid
flowchart TD
    C["Browser / AI crawler / agent / MCP client"] -->|HTTPS| E["Main project (www.caspeco.com)<br/>Vercel Edge: Firewall rule A (rate limit), B (bypass), C<br/>CDN cache"]
    E --> M{"middleware.ts / proxy.ts<br/>isAgentPath(pathname)?"}

    M -->|"yes: six agent pages, /agent-static/*<br/>/llms.txt /llms-full.txt /ai.txt<br/>/openapi.json /api-catalog.json<br/>/.well-known/ard.json /.well-known/api-catalog<br/>/.well-known/mcp/server-card.json<br/>/mcp /mcp/* /agent/v1 /agent/v1/*"| R["NextResponse.next()<br/>no locale rewrite"]
    M -->|"file-like path (/x.json, /.env)"| F["NextResponse.next()<br/>main site: public file or 404"]
    M -->|"no"| L["existing locale logic<br/>/sv/* → 301 /*<br/>/* → rewrite /sv/*"]
    L --> WP["existing pages<br/>app/[lang]/[slug]/… (WordPress content)"]

    R --> RW["beforeFiles rewrite (patch 0)<br/>→ AGENT_ORIGIN + same path"]
    RW -->|"proxied request"| AE["Agent project (caspeco-agent)<br/>Vercel Edge + Firewall"]

    AE --> D["Discovery route handlers<br/>(force-static)"]
    AE --> A["/agent/v1/* route handlers<br/>GET JSON, POST demo-request"]
    AE --> P["/mcp route handler<br/>mcp-handler 2.4, 14 tools"]
    AE --> AP["app/[lang]/agent/page.tsx<br/>/agent → /sv/agent, /en/agent, …<br/>JS and CSS from /agent-static"]

    D --> LIB["lib/agent/data.ts<br/>i18n.ts · config.ts"]
    A --> LIB
    P --> LIB
    AP --> LIB
    LIB --> JSON[("agent-data/*.json<br/>bundled at build")]

    A -->|POST demo-request.json| DR["lib/agent/demo-request.ts"]
    P -->|tools/call submit_demo_request| DR
```

ASCII version:

```text
 client (browser | crawler | agent | MCP client)
   |
   v
 www.caspeco.com  (main Vercel project)
   Edge ── Firewall (rule A: 5 POST/min/IP on demo-request; rule B: bypass bot challenges on agent paths)
   |       CDN cache
   v
 middleware.ts / proxy.ts
   |-- isAgentPath(path)? ----------- yes --> NextResponse.next() --> beforeFiles rewrite (patch 0)
   |   (15 rewrite sources, see section 1)                              |  to AGENT_ORIGIN + same path
   |-- file-like path? ------------- yes --> NextResponse.next() --> main site public file, or 404
   |-- else: existing locale logic (/sv/* 301 -> /*, /* rewrite -> /sv/*) --> existing WordPress-backed pages
                                                                        v
 caspeco-agent  (agent Vercel project, Root Directory caspeco-api)
   Edge ── Firewall (Bot Protection / AI Bots Off or Log), CDN cache
   |
   +--> app/[lang]/agent/page.tsx   (agent pages, 6 languages; assets from /agent-static)
   +--> discovery routes (static)
   +--> /agent/v1[/*]               (JSON API, POST demo-request)
   +--> /mcp                        (MCP server)

 discovery | JSON API | MCP tools | agent page
   \__________ all call lib/agent/data.ts (no HTTP self-calls) __________/
                              |
                     agent-data/*.json (bundled)
```

Request path in words: browser or agent → www Edge and Firewall → www middleware (`isAgentPath()` passes the path through untouched) → `beforeFiles` rewrite to the agent project → the agent project's route → the response goes back through www, so the public URL never changes. Without the middleware passthrough the locale logic would rewrite `/llms.txt` to `/sv/llms.txt` before the rewrite runs (middleware runs before `beforeFiles`).

### Static assets under `/agent-static`

The agent page uses a CSS module and Next client chunks. Proxied under www, a plain `/_next/static/...` URL would hit the main site's own assets and 404. The agent app therefore sets `assetPrefix: '/agent-static'` (the multi-zones pattern of Next.js): its HTML references `/agent-static/_next/static/...`, www rewrites `/agent-static/:path+` to the agent project, and the main site's `/_next` is untouched. The smoke test fetches the first such asset and expects 200.

### Client IP

Per-IP limits, the signed `client_ip` sent to WordPress and HubSpot all use `clientIp()` in `lib/agent/http.ts`, which the MCP tool code shares. Behind a proxy the right header is not obvious, so it is configurable: `AGENT_CLIENT_IP_HEADER` (if set, only that header is trusted; an invalid header name makes the IP unknown and fails closed), else on Vercel `x-vercel-forwarded-for`, then `x-forwarded-for`, then `x-real-ip` (elsewhere without the first). The first comma entry is trimmed and must be a valid IP address. To check what actually arrives through www and directly, set `AGENT_DIAGNOSTICS_TOKEN` (32+ characters, off by default) once: `GET /mcp` with the matching `x-agent-diagnostics-token` header then adds `X-Agent-Client-IP`, `X-Agent-Client-IP-Source` and `X-Agent-Diag-Headers` (timing-safe compare, never logged). Procedure and pass criteria: DEPLOYMENT.md, check L2. If real IPs do not arrive, the documented fallback R2 has the main middleware proxy the request and add a client-IP header and a shared secret (`caspeco-site/README.md` section 7; not built).

Key rules:

- One data source. The agent page, the JSON API, the MCP tools, llms.txt and llms-full.txt all read `agent-data/*.json` through `lib/agent/data.ts`. MCP tools call the library directly, never the API over HTTP.
- One URL source. Every path and absolute URL comes from `lib/agent/config.ts` (`SITE_URL = https://www.caspeco.com`, no trailing slash, no `/sv/` prefix). Agent endpoints never live under `/api/` (robots.txt disallows it).
- Narrow passthrough and narrow rewrites. Only the agent's own paths skip the main site's middleware and are rewritten to the agent project; the passthrough list and the rewrite sources are the same list (`caspeco-site/agent-proxy.mjs`, checked by the validator). The broad `/.well-known/` prefix was removed (review R-24).
- Fixed public origin. The app never reads the request host: every absolute URL, the `/mcp` Origin allow-list and the CORS origin of the demo-request POST use `https://www.caspeco.com`.
- Languages: `sv` (root), `en`, `no`, `fr`, `frbg`, `nl`. API and MCP take `lang=sv|en|no|fr|frbg|nl|all` (default `sv`, invalid → 400). BCP 47 tags (`sv-SE`, `en`, `nb-NO`, `fr-FR`, `fr-BE`, `nl`) are used for `hreflang`, `inLanguage` and `<html lang>`.
- Errors: JSON envelope `{ "error": { "code", "message" } }` with the status from `ERROR_STATUS` in `config.ts`.

## 2a. Agent page layout and caps

The agent page renders a single `<article id="agent-page">` inside the `<main>` of the app's own `app/[lang]/layout.tsx`, which also renders `<html lang>` and the discovery `<link>` tags. Sections, in order:

1. metadata
2. llm-discovery
3. agent-instructions
4. quick-answer
5. site-index
6. primary-contact
7. overview
8. contact
9. faq
10. products
11. solutions
12. industries
13. support
14. case-studies
15. integrations
16. articles
17. page-index (a pointer to `pages.json` and the sitemap, not a list of pages)

The JSON-LD `<script>` is at the end of the page. Overview, contact and FAQ come first so that LLM fetchers that truncate long pages still see them.

Caps (`AGENT_PAGE_CAPS` in `app/[lang]/agent/load.ts`) keep the HTML and the inlined RSC payload small (review R-06):

| List | Cap | Selection |
|---|---|---|
| articles | 20 | first 20 of the dataset order |
| integrations | 20 | one per category first |
| case studies | 10 | |
| FAQ | 25 | one per topic first |

Each capped list shows "Showing n of total" with a link to the JSON endpoint that holds the full list. Long descriptions, case quotes and article summaries are left off the page; they stay in the JSON API and in `llms-full.txt`. Page size per language (Next 16 build, 2026-12-04): sv 416 KB, en 420 KB, no 398 KB, fr 324 KB, frbg 316 KB, nl 295 KB, down from 0.6 to 1.26 MB. Contact starts about 20 KB into the HTML and FAQ about 33 KB in. About 63% of each page is the App Router's inlined RSC payload; lower caps in `AGENT_PAGE_CAPS` shrink it further.

## 3. Demo request flow

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant AG as AI agent
    participant V as Vercel Firewall
    participant N as Next.js (demo-request.ts)
    participant W as WordPress plugin caspeco-agent-leads
    participant M as wp_mail (Caspeco sales inbox)
    participant H as HubSpot Forms API (optional)

    U->>AG: "Book a Caspeco demo for my restaurant"
    Note over AG: Layer 1: MCP tool description / OpenAPI text:<br/>call only after the user explicitly asked
    AG->>V: POST /agent/v1/demo-request.json<br/>or MCP tools/call submit_demo_request
    V->>V: Rule A: max 5 POST / 60 s / IP (429)
    V->>N: request
    N->>N: 415 / 413 / 400 JSON checks (REST)
    N->>N: Layer 3: user_authorized_submission === true, else 403 consent_required
    N->>N: Layer 2: zod schema (z.literal(true)), else 400
    N->>N: config present? else 503 not_configured
    N->>N: honeypot filled? silent fake 202, not forwarded (checked after schema and config)
    N->>N: dedupe: same request delivered in the last 10 min? 202 with the original lead_id, not forwarded
    N->>N: rate limit (Upstash REST or in-memory): per IP 30 / 10 min, then per email 2 / 24 h, else 429 (denied requests not counted)
    N->>N: lead_id caspeco-lead-YYYY-XXXXXXXX<br/>HMAC-SHA256(secret, ts + "." + body)
    N->>W: POST https://…/wp-json/caspeco-agent/v1/demo-request (https only, no redirects)<br/>X-Caspeco-Timestamp, X-Caspeco-Signature: sha256=…<br/>signed body includes client_ip
    W->>W: verify signature (±300 s), consent again (403), throttle (per email 2 / 24 h, per IP 30 / 10 min), dedupe lead_id 600 s (repeat: 202, no second email)
    W->>M: wp_mail to the recipient set in WP settings (no default: 503 until set)
    W-->>N: 202 (Next stores the dedupe marker; on a failed forward it gives the email slot back instead)
    opt AGENT_HUBSPOT_ENABLED=true
        N->>H: submit to portal 144556501 (eu1), non-fatal
    end
    N-->>AG: 202 { status: "received", lead_id, received_at }
    AG-->>U: "Sent. Caspeco will contact you."
```

Responses: 202 accepted; 400 invalid JSON/validation; 403 consent missing; 413 body over 16 KB; 415 wrong Content-Type; 429 rate limited (`Retry-After`); 502 WordPress unreachable, redirecting or unexpected; 503 not configured (no WP endpoint or a placeholder containing `<`, no secret, `AGENT_LEADS_ENABLED=false`, or no recipient in WP). A filled honeypot field gets a silent fake 202 and is never forwarded (it is not in OpenAPI or schema.json).

Privacy: logs carry event names, lead ids, status codes, country and language only. No names, emails, phone numbers, messages or IP addresses are logged in Next.js; Redis rate-limit keys are HMAC-SHA256 of the IP or lowercased email, salted with `AGENT_RATE_LIMIT_SALT` (fallback: the HMAC secret). The WP plugin keys its throttle the same way and stores no address. The client IP travels inside the signed body (`client_ip`); `X-Forwarded-For` is still sent but is not signed, and WP prefers `client_ip`. HubSpot gets a consent block only when the agent supplies `agent_context.consent_statement`, and never an `ipAddress` for MCP.

## 4. Discovery graph

How an agent that knows only `www.caspeco.com` finds everything:

```mermaid
flowchart LR
    HOME["Any HTML page<br/>&lt;link rel=ard&gt; &lt;link rel=api-catalog&gt;<br/>&lt;link rel=service-desc&gt; &lt;link rel=alternate type=text/plain&gt;"]
    ROBOTS["/robots.txt<br/>discovery comments<br/>Content-Signal ai-train=no<br/>Disallow for 8 training crawlers"]
    SITEMAP["/sitemap.xml<br/>+ 6 agent pages, hreflang"]
    ARD["/.well-known/ard.json<br/>ARD 0.91, 7 entries"]
    CARD["/.well-known/mcp/server-card.json"]
    MCP["/mcp<br/>MCP server 'caspeco', 14 tools"]
    OAS["/openapi.json<br/>OpenAPI 3.1"]
    API["/agent/v1/index.json<br/>JSON API"]
    LINKSET["/.well-known/api-catalog<br/>RFC 9727 linkset"]
    APIS["/api-catalog.json<br/>APIs.json 0.16"]
    LLMS["/llms.txt"]
    LLMSF["/llms-full.txt"]
    AI["/ai.txt<br/>Allow-Training: no"]
    PAGE["/agent, /en/agent, …<br/>HTML + JSON-LD"]
    DEV["developers.caspeco.se<br/>(external, auth required)"]

    HOME --> ARD
    HOME --> LINKSET
    HOME --> OAS
    HOME --> LLMS
    ROBOTS --> SITEMAP
    ROBOTS --> LLMS
    ROBOTS --> ARD
    SITEMAP --> PAGE
    ARD --> CARD
    ARD --> OAS
    ARD --> LINKSET
    ARD --> LLMS
    ARD --> LLMSF
    ARD --> PAGE
    ARD --> DEV
    CARD --> MCP
    LINKSET --> OAS
    LINKSET --> CARD
    LINKSET --> DEV
    APIS --> OAS
    APIS --> MCP
    APIS --> ARD
    OAS --> API
    LLMS --> PAGE
    LLMS --> API
    LLMS --> MCP
    PAGE --> API
    PAGE --> MCP
    AI -.policy.-> LLMS
```

| Entry point | Media type | Points to |
|---|---|---|
| `<link>` tags + `Link` header on HTML pages | — | ARD manifest, API catalog, OpenAPI, llms.txt |
| `/robots.txt` | text/plain | sitemap; discovery comments for llms.txt, llms-full.txt, ai.txt, API catalog, ARD, OpenAPI, MCP, agent page |
| `/.well-known/ard.json` | application/json | 7 entries: MCP server card, REST API (OpenAPI), API catalog (linkset), llms.txt, llms-full.txt, agent page (6 language alternates in `metadata`), developer portal. Identifiers `urn:air:www.caspeco.com:<name>` |
| `/.well-known/api-catalog` | application/linkset+json (RFC 9727 profile) | anchor `https://www.caspeco.com/agent/v1/index.json` with `service-desc` (OpenAPI), `service-doc` (agent page) and `service-meta` (the index; `status` was dropped, it is meant for API health); anchor `/mcp` (service-desc server card, service-doc); developer portal |
| `/api-catalog.json` | application/json (APIs.json 0.16) | `apis` lists only the REST API, the MCP server and the developer portal; the OpenAPI property uses the standard type `OpenAPI`. Other discovery resources (llms files, ARD, agent pages, contact pages) are in the top-level `X-discovery` object |
| `/openapi.json` | application/vnd.oai.openapi+json;version=3.1 | all `/agent/v1/*` operations and schemas |
| `/.well-known/mcp/server-card.json` | application/mcp-server-card+json | remote `streamable-http` at `https://www.caspeco.com/mcp`, tool list under `_meta` |
| Every JSON API / text response | — | `Link: <…/openapi.json>; rel="service-desc", <…/.well-known/api-catalog>; rel="api-catalog"` |

## 5. Caching and runtime

| Route | Rendering | Cache |
|---|---|---|
| Discovery files, `index.json`, `schema.json`, server cards | `force-static` (built once per deploy) | `public, s-maxage=3600, stale-while-revalidate=86400` |
| `/agent/v1/{collection}.json`, item endpoints | per request (query-dependent; no `revalidate` export) | CDN by full URL incl. query, same header |
| `POST /agent/v1/demo-request.json` | `force-dynamic`, Node, `maxDuration = 30`, EU region via the project's Function Region setting | `no-store` |
| `/mcp` | `force-dynamic`, Node, `maxDuration = 60`, EU region via the project's Function Region setting | `no-store` (POST); the GET info document is `no-store` with `Vary: Accept` |
| Agent pages | static params for the 6 languages | prerendered at build (SSG, `dynamicParams = false`); served via www and its CDN |

Error responses on the JSON API: 4xx are cached `public, s-maxage=60`, 5xx are `no-store`, so a freshly added id stops returning a cached 404 within a minute.

A data refresh is a deploy: edit `agent-data/*.json` (or run `tools/refresh-agent-data.mjs`), bump `DATASET.dateModified` (and `DATASET.version` if the data shape changed) in `config.ts` (the single date and version source; `agent-data/meta.json` no longer exists), validate with `tools/validate-package.mjs`, then follow the release routine in `DATA-MAINTENANCE.md` and DEPLOYMENT.md (deploy the agent project, then purge the main project's CDN cache, because www may cache proxied responses).

## 6. Why Next.js-native instead of the WordPress-plugin model

GO MO's agentic-web method (skill `agentic-web-package-wordpress`) assumes a classic WordPress site: one plugin registers rewrite rules for `/llms.txt`, `/ai.txt`, `/agent`, REST routes under `/wp-json/…` and the MCP endpoint, and WordPress renders the public site. caspeco.com is different:

| Fact on caspeco.com | Consequence |
|---|---|
| The public origin `www.caspeco.com` is served by **Next.js on Vercel**; WordPress is a headless backend on another host | Anything a WP plugin publishes lives on the WP host, not on `www.caspeco.com`. Discovery files, `/.well-known/*`, the agent page and the API **must be on the public origin**, so they must be Next.js routes. Proxying them from Next to WP would add a second hop, a second cache and a dependency on the CMS being up |
| The main site's Next.js middleware owns routing (locale rewrite, `/sv` redirect) and runs before rewrites | The layer has to cooperate with it anyway (`isAgentPath()` passthrough, patch 1), which is a Next.js change on the main site |
| The page content already lives in WordPress, but agents need curated, sourced, multilingual entities (products, cases, integrations, FAQ) with stable ids | A curated JSON dataset in the repo, typed and validated at build, gives deterministic answers, reviewable diffs and no runtime CMS calls. A plugin would have to rebuild this model inside WordPress |
| MCP needs a Streamable HTTP server with JSON-RPC, tool schemas and long-lived requests | Vercel's `mcp-handler` + the MCP SDK run natively in a Next.js route handler on the Node runtime; there is no equivalent maintained PHP stack |
| Vercel gives CDN caching, Firewall rules and preview deployments per branch | Agent endpoints get the same caching, protection and review flow as the rest of the site |
| WordPress already sends mail and is where editors manage settings | **The only job left for WordPress** is the lead mailbox: the `caspeco-agent-leads` plugin verifies the HMAC-signed forward and calls `wp_mail` to a recipient editors set in WP admin (no default in code) |

Trade-offs accepted:

- Content edits in WordPress do not reach the agent data automatically. `tools/refresh-agent-data.mjs` re-harvests, and a human reviews the diff before deploy (see `DATA-MAINTENANCE.md`). This is deliberate: agent answers should change only through review.
- Two secrets must match (`AGENT_LEADS_HMAC_SECRET` on the agent Vercel project and the WP plugin secret, stored in its own option `caspeco_agent_leads_secret` or set with the `CASPECO_AGENT_LEADS_SECRET` constant in `wp-config.php`, which wins). Until both and the WP recipient are set, the demo endpoint answers 503 `not_configured` and the rest of the layer works normally.
- The WP plugin's throttle uses the `client_ip` inside the signed body, so a proxy in front of WordPress cannot collapse all leads into one bucket. That value is only as good as the IP the agent app sees through www (see the client IP section and check L2). On MCP the "client IP" is the AI platform's egress IP, which is why the main control is the per-email limit (2 per 24 h) and the per-IP ceiling is loose (30 per 10 min).

## 7. Why a separate project instead of copying the code into the main site

The first version of this package asked Caspeco to copy files into its Next.js repository and install dependencies there. The app is now its own Vercel project and www proxies to it (the model also used for other GO MO clients).

| Reason | Effect |
|---|---|
| The main repo is not ours and is not visible to us | A copy-in needs many guessed file names; a separate app can be built, tested and released by itself. The main site needs a kit file, rewrites and small patches |
| Dependency and Next version coupling (`mcp-handler`, MCP SDK v2, zod 4, Next 15 vs 16) | The agent app pins its own versions; the main site installs nothing |
| Release cadence: the data is refreshed monthly | An agent release needs no deploy of the main site (only a new `site-jsonld.json` or a kit path change does) |
| Blast radius | A bad agent release is rolled back in the agent project (Instant Rollback) without touching www; emergency off is a Firewall rule or removing the rewrites |
| Secrets | HMAC secret, store tokens and diagnostics token live only on the agent project |

Costs: one extra hop (keep both projects in the same function region), a second Firewall configuration, direct access to the agent project's own domain that skips the main project's Firewall (so the agent project needs its own shared abuse protection, checks L2 and L3), and cached proxied responses on www that must be purged after a release.
