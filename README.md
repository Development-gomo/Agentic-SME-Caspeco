# Caspeco Agentic Web package

A standalone Next.js 16 app that makes https://www.caspeco.com/ readable and usable by AI agents: discovery files (`llms.txt`, `ai.txt`, ARD manifest, OpenAPI, API catalog), a curated, sourced, six-language dataset exposed as a JSON API and an MCP server, one machine-readable `/agent` page per language, and a consent-gated "request a demo" action that emails Caspeco sales through a small WordPress plugin.

The app runs as its **own Vercel project** (`caspeco-agent`, Root Directory `caspeco-api`). www.caspeco.com proxies the agent paths to it with `beforeFiles` rewrites, so every public URL stays `https://www.caspeco.com/...`. Nothing from the app is copied into Caspeco's main repository; the main site only gets a small kit (`caspeco-site/`) and a few patches. The WordPress plugin only sends the lead email. Version 1.0.0 (2026-12-08), prepared by GO MO Group for Caspeco's developers and GO MO's team. Changes per version: [CHANGELOG.md](CHANGELOG.md).

## Package layout

```
agentic-web-package/
  caspeco-api/            the deployable app (Next.js 16.4.6, Node 22) and the Vercel Root Directory
                          app/ lib/agent/ agent-data/ public/robots.txt next.config.mjs package.json package-lock.json
                          (/[lang]/agent, /agent/v1, /mcp, /openapi.json, /llms.txt, /llms-full.txt, /ai.txt,
                          /api-catalog.json, /.well-known/*; JS and CSS under /agent-static)
  caspeco-site/           kit for the main site (www.caspeco.com): agent-proxy.mjs (rewrite and passthrough lists),
                          site-jsonld.json (generated), README.md
  caspeco-agent-leads/    WordPress plugin (wp-content/plugins/)
  tools/                  smoke-test (.mjs, .ps1, .sh), validate-package.mjs, export-site-jsonld.mjs,
                          refresh-agent-data.mjs, sign-test-request.mjs; not deployed
  docs/                   architecture, patches, testing, data maintenance, security, review notes; not deployed
  preview/                rendered samples of the app's output; not deployed
  ai.txt                  reference copy of what the app serves; do not put in any public/ folder
  llms.txt                reference copy, same rule
  api-catalog.json        reference copy, same rule
  robots-addition.txt     lines to merge into the main site's robots.txt (patch 6)
  DEPLOYMENT.md           setup, release, checks, rollback, monitoring
  CHANGELOG.md            versions
```

- `caspeco-api/` also holds the MCP server (served at `/mcp`), so there is no separate MCP folder.
- The three root reference files are byte-identical to what the app serves and to the copies in `preview/`; `tools/validate-package.mjs` checks this. They are documentation only. The agent project's `public/` holds only a `robots.txt` that disallows everything (the agent project's own domain is not a public site; the canonical robots and sitemap stay on the main site).
- `llms-full.txt` is served too, but its sample lives only in `preview/` (720 KB).
- Earlier paths and layout changes are recorded in docs/REVIEW-LOG.md.

## Quick start

```bash
cd caspeco-api
npm ci
npm test            # next typegen + tsc --noEmit, then validate-package --strict (offline)
npm run build       # next build; the six agent pages are prerendered
npm start           # http://localhost:3000
```

From the repository root, with the app running:

```bash
node tools/smoke-test.mjs --mode agent --base-url http://localhost:3000
node tools/validate-package.mjs --strict --base-url http://localhost:3000
```

Without the WordPress variables, demo requests answer 503 `not_configured` and everything else works. Variables: `caspeco-api/.env.example`. More commands: [docs/TESTING.md](docs/TESTING.md).

## How deployment works

1. **Agent project.** Create the Vercel project `caspeco-agent` with Root Directory `caspeco-api`, set its environment variables, deploy. Details, env vars, firewall, release steps, checks before leads go on, rollback: [DEPLOYMENT.md](DEPLOYMENT.md).
2. **Main site.** Caspeco's developers copy `caspeco-site/agent-proxy.mjs` into the main repo, add the `beforeFiles` rewrites to `AGENT_ORIGIN` (the agent project's production domain) and let the agent paths through their locale middleware, plus the smaller patches (404 hygiene, discovery links, hreflang, JSON-LD, sitemap, robots). All 16 patches (0 to 15), with code and verify commands: [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md). The kit is explained in [caspeco-site/README.md](caspeco-site/README.md).
3. **WordPress.** Install and configure the plugin (DEPLOYMENT.md section 6, [caspeco-agent-leads/readme.txt](caspeco-agent-leads/readme.txt)).
4. **Verify** with the smoke test in `agent` mode against the agent project and in `site` mode against www.

Deploy order: the agent project first, then the main site.

## What is included

| Deliverable | Path in this package | Public URL (on www.caspeco.com, proxied) |
|---|---|---|
| Agent page, 6 languages | `caspeco-api/app/[lang]/agent/` (plus `app/[lang]/layout.tsx`: `<html lang>`, discovery `<link>` tags) | `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent` |
| llms.txt / llms-full.txt | `caspeco-api/app/llms.txt/`, `caspeco-api/app/llms-full.txt/` | `/llms.txt`, `/llms-full.txt` |
| AI usage policy | `caspeco-api/app/ai.txt/` | `/ai.txt` (`Allow-Training: no`) |
| ARD manifest | `caspeco-api/app/.well-known/ard.json/` | `/.well-known/ard.json` |
| OpenAPI 3.1 | `caspeco-api/app/openapi.json/`, data in `caspeco-api/agent-data/openapi.json` | `/openapi.json` |
| API catalog (RFC 9727 linkset) | `caspeco-api/app/.well-known/api-catalog/` | `/.well-known/api-catalog` |
| API catalog (APIs.json) | `caspeco-api/app/api-catalog.json/` | `/api-catalog.json` |
| MCP server card | `caspeco-api/app/.well-known/mcp/server-card.json/` | `/.well-known/mcp/server-card.json` |
| JSON API (13 GET collections, 3 item endpoints) | `caspeco-api/app/agent/v1/**` (`route.ts` = `GET /agent/v1`, 308 to `index.json`) | `/agent/v1` (redirect), `/agent/v1/index.json`, `schema.json`, `company.json`, `products.json`, `products/{id}.json`, `solutions.json`, `industries.json`, `integrations.json`, `integrations/{id}.json`, `case-studies.json`, `case-studies/{id}.json`, `articles.json`, `faq.json`, `support.json`, `pages.json`, `search.json` |
| Demo request (POST) | `caspeco-api/app/agent/v1/demo-request.json/`, `caspeco-api/lib/agent/demo-request.ts` | `POST /agent/v1/demo-request.json` |
| MCP server (14 tools) | `caspeco-api/app/mcp/route.ts`, `caspeco-api/lib/agent/mcp-tools.ts` (runtime), `caspeco-api/lib/agent/mcp-catalog.ts` (tool metadata only) | `/mcp` (Streamable HTTP, stateless) |
| Agent static assets | built by Next.js (`assetPrefix` in `caspeco-api/next.config.mjs`) | `/agent-static/_next/...` |
| Curated dataset | `caspeco-api/agent-data/*.json` | feeds everything above |
| Library (data, i18n, schemas, rate limit, client IP, HubSpot adapter, `site-jsonld.ts` Organization/WebSite builders) | `caspeco-api/lib/agent/` | - |
| Main-site kit | `caspeco-site/agent-proxy.mjs` (rewrites, `isAgentPath()`), `caspeco-site/site-jsonld.json` (generated) | - |
| WordPress lead mailer (plugin v1.1.0) | `caspeco-agent-leads/` | `<wp-host>/wp-json/caspeco-agent/v1/demo-request` (called server to server only) |
| robots.txt additions (training crawlers disallowed, `Content-Signal` in every group) | `robots-addition.txt` | `/robots.txt` (merged into the main site's robots source, patch 6; not served by the agent project) |
| Tools | `tools/` (`smoke-test.mjs` + `.ps1`/`.sh` wrappers with `--mode agent\|site`, `validate-package.mjs`, `export-site-jsonld.mjs`, `refresh-agent-data.mjs`, `sign-test-request.mjs`: the signed test request for the WP plugin, kept out of the plugin zip) | - |
| Local renders for review | `preview/` | not deployed (see `preview/README.md`) |

MCP tools: `get_company`, `list_products`, `get_product`, `list_solutions`, `list_industries`, `list_integrations`, `get_integration`, `list_case_studies`, `get_case_study`, `list_articles`, `get_faq`, `get_support_resources`, `search_site`, `submit_demo_request`. Every read tool and endpoint takes `lang`.

## Architecture at a glance

One dataset (`agent-data/*.json`) feeds the agent pages, JSON API, MCP tools, `llms.txt` and `llms-full.txt` through `lib/agent/data.ts`; every URL comes from `lib/agent/config.ts` (`SITE_URL` is `https://www.caspeco.com`, never the request host). On www, the main site's middleware lets only the agent's own paths through (`isAgentPath()`) before its locale rewrite, and `beforeFiles` rewrites send them to the agent project. A demo request passes a three-layer consent gate, validation and rate limits (per email 2 per 24 h, per IP 30 per 10 min), then is HMAC-signed and forwarded to WordPress, which emails the recipient configured in WP admin. The client IP comes from a configurable header (`AGENT_CLIENT_IP_HEADER`), and an optional diagnostics token helps verify it once. Diagrams, request flow, discovery graph and caching: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Languages

| Code | Language | URL prefix | BCP 47 (hreflang, `inLanguage`) |
|---|---|---|---|
| `sv` (default) | Swedish | none (`/`) | `sv-SE` |
| `en` | English | `/en` | `en` |
| `no` | Norwegian | `/no` | `nb-NO` |
| `fr` | French | `/fr` | `fr-FR` |
| `frbg` | Belgian French | `/frbg` | `fr-BE` |
| `nl` | Dutch | `/nl` | `nl` |

API and MCP accept `lang=sv|en|no|fr|frbg|nl|all` (default `sv`; invalid gives 400). Text exists only where the site has it in that language; nothing is machine-translated.

## Documents

| Document | Purpose |
|---|---|
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel project setup, env vars, main-site changes, WordPress, firewall, release steps, checks before leads, monthly release, rollback, monitoring |
| [CHANGELOG.md](CHANGELOG.md) | What changed per version |
| [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md) | 16 patches (0 to 15) to Caspeco's main site, WordPress and Vercel, with rollout order |
| [caspeco-site/README.md](caspeco-site/README.md) | The main-site kit: rewrites, passthrough, JSON-LD file, firewall, fallback |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Two-project architecture, request flow, demo flow, discovery graph, caching |
| [docs/AUDIT-FINDINGS-2026-12-02.md](docs/AUDIT-FINDINGS-2026-12-02.md) | Baseline measurements and evidence |
| [docs/DATA-MAINTENANCE.md](docs/DATA-MAINTENANCE.md) | Editing and refreshing `agent-data`, the release routine |
| [docs/SECURITY-AND-PRIVACY.md](docs/SECURITY-AND-PRIVACY.md) | Consent gate, HMAC, rate limits, client IP, GDPR, secrets, incident response |
| [docs/TESTING.md](docs/TESTING.md) | Local, smoke (agent and site mode), curl, MCP, PageSpeed and validation commands |
| [docs/REVIEW-LOG.md](docs/REVIEW-LOG.md) | Review and conversion history |
| [caspeco-api/DEPENDENCIES.md](caspeco-api/DEPENDENCIES.md) | Pinned packages, env vars, Next.js notes |
| [caspeco-api/.env.example](caspeco-api/.env.example) | Environment variable template |
| [caspeco-agent-leads/readme.txt](caspeco-agent-leads/readme.txt) | Plugin install, settings, endpoint contract |
| [robots-addition.txt](robots-addition.txt) | robots.txt changes (see also patch 6) |
| [preview/README.md](preview/README.md) | What the rendered samples in `preview/` are |

## Baseline and what this package fixes

Measured 2026-12-02 on the live site (details in the audit findings):

| Check | Baseline | Cause | Fix |
|---|---|---|---|
| PageSpeed **Agentic Browsing** | **3/4** (mobile and desktop). `ard-schema` fails | `/.well-known/ard.json` is rewritten to a 200 HTML page | ARD route + `<link rel="ard">` + proxy rewrites and middleware passthrough (patches 0, 1, 5) |
| Unknown URLs | 200 HTML soft 404, incl. `/.env`, `/wp-login.php` | `notFound()` thrown inside Suspense, and the locale rewrite | Patches 1 and 3 |
| ChatGPT assessment: discovery | robots, sitemap, llms.txt, API catalog, JSON-LD, hreflang "could not be verified" | no `<link>`/hreflang, English-only `llms.txt` | Discovery files, patches 5, 6, 8, 11 |
| ChatGPT assessment: FAQ | questions returned without answers (Booking page, English Help Center) | answers only in JSON-LD/RSC, not initial HTML | Patch 7; FAQ also served by `/agent/v1/faq.json` and the agent pages |
| ChatGPT assessment: actions | no agent-usable demo workflow; developer portal not linked | HubSpot embed only | Consent-gated demo request (REST + MCP), patch 12 |
| Lighthouse (other categories) | Performance 82 mobile / 94 desktop, Accessibility 94, Best Practices 96, SEO 92 | not affected by this package | not targeted |

The three WebMCP audits are unscored and stay "not applicable" unless optional patch 15 is applied.

## Status

Status (2026-12-08): v1.0.0, converted to a standalone Next.js app. Ready for Caspeco's developers to set up the agent project and apply the main-site patches. **Not deployed.** No access to Caspeco's repository, WordPress admin or Vercel was available, so file names in the patch guide are inferred from live evidence.

- **Standalone conversion (2026-12-08)**, verified on a fresh `git ls-files` copy: `npm ci` clean with one zod version, `npm audit --omit=dev` 0 vulnerabilities, `npm test` (next typegen, tsc, `validate-package --strict`) 0 errors and 0 warnings, `next build` on Next.js 16.4.6 without warnings (19 static pages, the six agent pages prerendered). Smoke test in agent mode against the app: 74 pass, 0 fail, 0 warn, 1 skip (sitemap, by design) with `--allow-lead-test`. Through a simulated www (a local Next.js 16.4.6 app with a Caspeco-like middleware and the kit's rewrites) in site mode: 75 pass, 0 fail. `validate-package --strict --base-url` 0/0 on both, with 12 of 12 JSON-LD nodes equal. Next.js 15 is no longer tested for the app (pinned 16.4.6). Details: docs/TESTING.md and docs/REVIEW-LOG.md.
- Earlier history: second review (2026-12-07, fixes V-01..V-07), restructure (2026-12-07) and the first build on Next.js 15.5.29 and 16.4.6 (2026-12-04): see `docs/REVIEW-LOG.md`.
- The real lead path (WordPress mailer, real client IP, shared rate-limit store) must pass checks L1 to L3 in DEPLOYMENT.md before leads are switched on in production.
- Redocly lint of the OpenAPI file is valid with no warnings; the ARD manifest is valid against the official schema.

## Open items needing Caspeco input

| # | Item | Needed for |
|---|---|---|
| 1 | **Lead recipient email** (and optional per-country recipients for SE, NO, FR, BE, NL). Code has no default; `info@caspeco.se` is the published general address. | Demo requests answer 503 until set in WP admin |
| 2 | **HubSpot form GUID**, only if HubSpot delivery is wanted: a dedicated form in portal 144556501 (eu1) with fields `firstname, lastname, email, phone, company, country, message` | `AGENT_HUBSPOT_ENABLED=true` |
| 3 | **Vercel project and Firewall**: someone with team admin rights creates the `caspeco-agent` project (Root Directory `caspeco-api`, Node 22, same region as www, production domain open) and the rules for both projects (patch 4, DEPLOYMENT.md section 7) | Agent paths reachable; POST rate limited |
| 4 | **Git repository** that holds this package and is connected to the agent project | Vercel deploys |
| 5 | **Real main-site repo paths**: confirm the middleware/proxy file, `next.config`, layout, robots source, sitemap source, `@/` alias vs `src/` | Patches 0 to 11 |
| 6 | **WordPress host/URL** of the backend (must be `https://`, reachable from Vercel and answering 401 `invalid_signature` to an unsigned POST), plus an authenticated SMTP plugin with SPF/DKIM/DMARC | `AGENT_LEADS_WP_ENDPOINT`, mail delivery |
| 7 | **Shared-rate-limit store** (Upstash or Vercel KV): needed before leads go on (check L3) | Limits and the 10-minute demo-request dedupe shared across serverless instances |
| 8 | **Real client IP** check on the agent project (check L2, diagnostics token) | Per-IP limits and the signed `client_ip` |
| 9 | **Site content issues** found in the audit (81 articles with several `<h1>`, 62 pages without meta description, 8 broken switcher alternates, `-2`/`-2-2` duplicates, FAQ entities, `/integrations` 301 link; patches 12-14) | Owned by the content team |
| 10 | **Review of curated data** by Caspeco marketing (names, claims, leadership only if published) before launch | Data accuracy |
| 11 | **Owner** for the monthly data release (see docs/DATA-MAINTENANCE.md) | Ongoing |
| 12 | **Legal approval** of the HubSpot consent wording, and the **training-crawler decision** (Google-Extended is disallowed by default and can be revisited) | `AGENT_HUBSPOT_ENABLED=true`; robots.txt |
