# Caspeco Agentic Web package

A deploy-ready layer that makes https://www.caspeco.com/ readable and usable by AI agents: discovery files (`llms.txt`, `ai.txt`, ARD manifest, OpenAPI, API catalog), a curated, sourced, six-language dataset exposed as a JSON API and an MCP server, one machine-readable `/agent` page per language, and a consent-gated "request a demo" action that emails Caspeco sales through a small WordPress plugin. It is built Next.js-native for Caspeco's existing stack (Next.js App Router on Vercel, headless WordPress); the WordPress plugin only sends the lead email. Prepared by GO MO Group, 2026-12-02, for Caspeco's developers and GO MO's team.

## Package layout

The layout mirrors the GO MO runbook's file set.

```
agentic-web-package/
  ai.txt                  reference copy: served by the Next.js route, do not deploy, do not put in public/
  llms.txt                reference copy: served by the Next.js route, do not deploy, do not put in public/
  api-catalog.json        reference copy: served by the Next.js route, do not deploy, do not put in public/
  robots-addition.txt     merge into the site's robots (see DEPLOYMENT-CHECKLIST.md)
  caspeco-api/            Caspeco's Next.js repo on Vercel: every route in "What is included" below
                          (/agent/v1, /openapi.json, /mcp, /[lang]/agent, /llms.txt, /llms-full.txt,
                          /ai.txt, /api-catalog.json, /.well-known/*)
  caspeco-agent-leads/    WordPress plugin: wp-content/plugins/
  tools/                  not deployed
  docs/                   not deployed
  preview/                not deployed
  static/                 optional: static/.well-known/ard.json can replace the generated ARD route, see below
```

- `caspeco-api/` is the runbook's `domain-api/` and also holds the MCP server (served by Next.js at `/mcp`), so there is no separate `domain-mcp/`.
- The three root reference files are byte-identical to what Next.js serves and to the copies in `preview/`; `tools/validate-package.mjs` checks this. They are documentation only. Copying them into the Next.js `public/` folder would clash with the `app/ai.txt`, `app/llms.txt` and `app/api-catalog.json` routes (patch 2 even removes `public/llms.txt`).
- `llms-full.txt` is served too, but its sample lives only in `preview/` (720 KB).
- Earlier paths are recorded in docs/REVIEW-LOG.md.

## What is included

| Deliverable | Path in this package | Public URL (after deploy) |
|---|---|---|
| Agent page, 6 languages | `caspeco-api/app/[lang]/agent/` | `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent` |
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
| Curated dataset | `caspeco-api/agent-data/*.json` | feeds everything above |
| Library (data, i18n, schemas, rate limit, HubSpot adapter, `site-jsonld.ts` Organization/WebSite builders) | `caspeco-api/lib/agent/` | - |
| WordPress lead mailer (plugin v1.1.0) | `caspeco-agent-leads/` | `<wp-host>/wp-json/caspeco-agent/v1/demo-request` (called server to server only) |
| robots.txt additions (training crawlers disallowed, `Content-Signal` in every group) | `robots-addition.txt` | `/robots.txt` (merged into Caspeco's robots source: `public/robots.txt` or a route handler) |
| Tools | `tools/` (`smoke-test.mjs` + `.ps1`/`.sh` wrappers, `validate-package.mjs`, `refresh-agent-data.mjs`, `sign-test-request.mjs`: the signed test request for the WP plugin, kept out of the plugin zip) | - |
| Static ARD manifest (ready-made copy; use it **instead of** the generated route, never both) | `static/.well-known/ard.json` | `/.well-known/ard.json` (copy to `public/.well-known/ard.json`; see `static/README.md`) |
| Local renders for review | `preview/` | not deployed (see `preview/README.md`) |

MCP tools: `get_company`, `list_products`, `get_product`, `list_solutions`, `list_industries`, `list_integrations`, `get_integration`, `list_case_studies`, `get_case_study`, `list_articles`, `get_faq`, `get_support_resources`, `search_site`, `submit_demo_request`. Every read tool and endpoint takes `lang`.

## Architecture at a glance

One dataset (`agent-data/*.json`) feeds the agent pages, JSON API, MCP tools, `llms.txt` and `llms-full.txt` through `lib/agent/data.ts`; every URL comes from `lib/agent/config.ts`. The site middleware/proxy lets only the agent's own paths through (`isAgentPath()`) before its locale rewrite. A demo request passes a three-layer consent gate, validation and rate limits (per email 2 per 24 h, per IP 30 per 10 min), then is HMAC-signed and forwarded to WordPress, which emails the recipient configured in WP admin. Diagrams, request flow, discovery graph and caching: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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

## Install order (summary)

Full step-by-step with checkboxes: [DEPLOYMENT-CHECKLIST.md](DEPLOYMENT-CHECKLIST.md).

1. Copy `caspeco-api/app`, `caspeco-api/lib`, `caspeco-api/agent-data` into the Caspeco repo (keep them siblings; `lib/agent/data.ts` imports `../../agent-data`). Install pinned dependencies (`caspeco-api/DEPENDENCIES.md`). Do not copy the root `ai.txt`, `llms.txt` or `api-catalog.json` (reference copies only).
2. Apply patches 1 and 2 (middleware/proxy passthrough, delete `public/llms.txt`) and 3c (reject unknown `lang`): see [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md).
3. Install and configure the WordPress plugin; set the env vars in Vercel (`caspeco-api/.env.example`).
4. Apply Vercel Firewall rules (patch 4), deploy to a Preview, run `tools/smoke-test`.
5. Apply patches 5, 6, 9, 11, then 3a/3b, 7, 8, 10; content patches 12-14 with the content team.
6. Re-run PageSpeed and ChatGPT checks, promote to production, monitor.

## Documents

| Document | Purpose |
|---|---|
| [DEPLOYMENT-CHECKLIST.md](DEPLOYMENT-CHECKLIST.md) | Ordered rollout with checkboxes and rollback |
| [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md) | 15 patches to Caspeco's app, WordPress and Vercel, with rollout order |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Request flow, demo flow, discovery graph, caching, why Next.js-native |
| [docs/AUDIT-FINDINGS-2026-12-02.md](docs/AUDIT-FINDINGS-2026-12-02.md) | Baseline measurements and evidence |
| [docs/DATA-MAINTENANCE.md](docs/DATA-MAINTENANCE.md) | Editing and refreshing `agent-data` |
| [docs/SECURITY-AND-PRIVACY.md](docs/SECURITY-AND-PRIVACY.md) | Consent gate, HMAC, rate limits, GDPR, secrets, incident response |
| [docs/TESTING.md](docs/TESTING.md) | Local, smoke, curl, MCP, PageSpeed and validation commands |
| [caspeco-api/DEPENDENCIES.md](caspeco-api/DEPENDENCIES.md) | Pinned packages, env vars, Next.js notes |
| [caspeco-api/.env.example](caspeco-api/.env.example) | Environment variable template |
| [caspeco-agent-leads/readme.txt](caspeco-agent-leads/readme.txt) | Plugin install, settings, endpoint contract |
| [robots-addition.txt](robots-addition.txt) | robots.txt changes (see also patch 6) |
| [static/README.md](static/README.md) | When to use the static `ard.json` copy, and how to keep it current |
| [preview/README.md](preview/README.md) | What the rendered samples in `preview/` are |

## Baseline and what this package fixes

Measured 2026-12-02 on the live site (details in the audit findings):

| Check | Baseline | Cause | Fix |
|---|---|---|---|
| PageSpeed **Agentic Browsing** | **3/4** (mobile and desktop). `ard-schema` fails | `/.well-known/ard.json` is rewritten to a 200 HTML page | ARD route + `<link rel="ard">` + middleware passthrough (patches 1, 5) |
| Unknown URLs | 200 HTML soft 404, incl. `/.env`, `/wp-login.php` | `notFound()` thrown inside Suspense, and the locale rewrite | Patches 1 and 3 |
| ChatGPT assessment: discovery | robots, sitemap, llms.txt, API catalog, JSON-LD, hreflang "could not be verified" | no `<link>`/hreflang, English-only `llms.txt` | Discovery files, patches 5, 6, 8, 11 |
| ChatGPT assessment: FAQ | questions returned without answers (Booking page, English Help Center) | answers only in JSON-LD/RSC, not initial HTML | Patch 7; FAQ also served by `/agent/v1/faq.json` and the agent pages |
| ChatGPT assessment: actions | no agent-usable demo workflow; developer portal not linked | HubSpot embed only | Consent-gated demo request (REST + MCP), patch 12 |
| Lighthouse (other categories) | Performance 82 mobile / 94 desktop, Accessibility 94, Best Practices 96, SEO 92 | not affected by this package | not targeted |

The three WebMCP audits are unscored and stay "not applicable" unless optional patch 15 is applied.

## Status

Status: ready for Caspeco's developers to integrate (2026-12-04). Review done, all findings fixed or handed to Caspeco as decisions, rebuilt and re-tested.

- Built and tested in a scaffold that mimics Caspeco's routing, on **Next.js 15.5.29** and **16.4.6**, TypeScript 5.9 strict: `tsc --noEmit` and `next build` clean; smoke tests: 65/65 passed on both on 2026-12-04, including a real signed lead through an https mock WordPress. See `research/build-fixes.md` (not shipped).
- Second review (2026-12-07): fixes V-01..V-07 (origin check on `/mcp`, `lang` prototype lookup, rate-limit counting and `Retry-After`, email validation, Next.js dedupe, forward timeout, honeypot order) re-tested on Next.js 16.4.6: `tsc --noEmit` and `next build` clean, smoke tests **71/71** passed with `--allow-lead-test`. See `docs/REVIEW-LOG.md`.
- Restructure (2026-12-07): layout changed to the runbook file set (`caspeco-api/`, `caspeco-agent-leads/`, `robots-addition.txt`, root reference copies of `ai.txt`, `llms.txt`, `api-catalog.json`). Files moved with identical hashes; re-tested on Next.js **16.4.6** and **15.5.29**: `tsc --noEmit` and `next build` clean, smoke tests **71/71** on both, `validate-package --strict` 0/0. See `docs/REVIEW-LOG.md`.
- **Not deployed.** No access to Caspeco's repository, WordPress admin or Vercel was available, so file names in the patch guide are inferred from live evidence.
- `validate-package`: 0 errors, 0 warnings (confirmed in the final build); Redocly lint valid with no warnings after removing an unused schema; ARD manifest valid against the official schema.

## Open items needing Caspeco input

| # | Item | Needed for |
|---|---|---|
| 1 | **Lead recipient email** (and optional per-country recipients for SE, NO, FR, BE, NL). Code has no default; `info@caspeco.se` is the published general address. | Demo requests answer 503 until set in WP admin |
| 2 | **HubSpot form GUID**, only if HubSpot delivery is wanted: a dedicated form in portal 144556501 (eu1) with fields `firstname, lastname, email, phone, company, country, message` | `AGENT_HUBSPOT_ENABLED=true` |
| 3 | **Vercel Firewall**: someone with project admin rights creates rules A and B (patch 4) and confirms the AI Bots ruleset and Attack Challenge Mode state | Agents reach the endpoints; POST is rate limited |
| 4 | **Real repo paths**: confirm middleware/proxy file, layout, robots source, sitemap source, `@/` alias vs `src/` | Patches 1-11 |
| 5 | **WordPress host/URL** of the backend (must be `https://`, reachable from Vercel and answering 401 `invalid_signature` to an unsigned POST), plus an authenticated SMTP plugin with SPF/DKIM/DMARC | `AGENT_LEADS_WP_ENDPOINT`, mail delivery |
| 6 | **Shared-rate-limit store** (Upstash or Vercel KV) - recommended, optional | Limits and the 10-minute demo-request dedupe shared across serverless instances |
| 7 | **Site content issues** found in the audit (81 articles with several `<h1>`, 62 pages without meta description, 8 broken switcher alternates, `-2`/`-2-2` duplicates, FAQ entities, `/integrations` 301 link; patches 12-14) | Owned by the content team |
| 8 | **Review of curated data** by Caspeco marketing (names, claims, leadership only if published) before launch | Data accuracy |
| 9 | **Owner** for monthly data refresh (see DATA-MAINTENANCE) | Ongoing |
| 10 | **Legal approval** of the HubSpot consent wording, and the **training-crawler decision** (Google-Extended is disallowed by default and can be revisited) | `AGENT_HUBSPOT_ENABLED=true`; robots.txt |
