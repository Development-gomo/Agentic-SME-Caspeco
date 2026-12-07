# Deployment checklist

Ordered rollout of the Caspeco Agentic Web package. Patch numbers refer to [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md), which has the code and verify commands for each. `$PREVIEW` below is the Vercel Preview URL; `$PROD` is `https://www.caspeco.com`.

## 0. Prerequisites

- [ ] Node 20+ locally (the tools need it); Caspeco app on Next.js 15.5 or 16.x (App Router), TypeScript, `resolveJsonModule: true`.
- [ ] Access: Caspeco repo, Vercel project (admin, for Firewall and env vars), WordPress admin on the backend host (plugin install).
- [ ] Decisions in hand: lead recipient email (default, optional per country SE/NO/FR/BE/NL); whether HubSpot delivery is wanted (form GUID); whether Upstash/Vercel KV is available for shared rate limiting.
- [ ] Repo facts confirmed: middleware (`middleware.ts`) or proxy (`proxy.ts`) file; `app/[lang]/layout.tsx`; robots.txt source (`public/robots.txt` or a route handler); sitemap source (`app/sitemap.ts`); whether the project uses `src/` and an `@/` alias.
- [ ] **ARD manifest: route or static file, not both.** Default: deploy `app/.well-known/ard.json/route.ts`. Only if the manifest must go live before the rest of the package (or be hosted elsewhere), copy `static/.well-known/ard.json` to `public/.well-known/ard.json` and leave the route out; see `static/README.md`. Either way the middleware must pass `/.well-known/ard.json` through (patch 1).
- [ ] **List the current `/.well-known/*` responses before deploying** (R-24): `curl -sI https://www.caspeco.com/.well-known/security.txt`, `apple-app-site-association`, `assetlinks.json`, and any other file the site serves there. Only three agent paths now bypass the middleware (`/.well-known/ard.json`, `/.well-known/api-catalog`, `/.well-known/mcp/*`); everything else under `/.well-known/` keeps its current handling. Note anything that changes.
- [ ] Baseline saved: PageSpeed (mobile and desktop) and ChatGPT assessment already in `agenticweb/pagespeed-2026-12-02` and `agenticweb/chatgpt-share-2026-12-02`; do not overwrite.
- [ ] Work on a branch so Vercel creates a Preview.

## 1. Copy the files into the repo

`caspeco-api/app`, `caspeco-api/lib` and `caspeco-api/agent-data` must stay siblings (package files use relative imports; `lib/agent/data.ts` imports `../../agent-data/*.json`). Put them all at the repo root, or all under `src/`.

| Package | Repo (no `src/`) | Repo (with `src/`) |
|---|---|---|
| `caspeco-api/app/**` | `app/**` (merges into the existing `app/`, adds `app/[lang]/agent/`) | `src/app/**` |
| `caspeco-api/lib/agent/**` | `lib/agent/**` | `src/lib/agent/**` |
| `caspeco-api/agent-data/**` | `agent-data/**` | `src/agent-data/**` |
| `caspeco-api/.env.example` | merge names into the repo's `.env.example` | same |
| `caspeco-agent-leads/` | not in the Next.js repo (step 5) | - |
| `tools/**` | `tools/**` (or keep outside the repo; `validate-package` takes `--nextjs-dir`, `refresh-agent-data` takes `--data-dir`) | same |

- [ ] Copy the three folders. Check for path collisions first: the repo must not already have `app/mcp`, `app/.well-known`, `app/agent`, `app/openapi.json`, `app/api-catalog.json`, `app/ai.txt`, `app/llms*.txt`.
- [ ] Do not copy `preview/` or `docs/` into the app.
- [ ] Do not copy the package-root `ai.txt`, `llms.txt` and `api-catalog.json` either: they are reference copies, not deployed (the Next.js routes serve these files, and copies in `public/` would clash with them).
- [ ] If patches use `@/lib/agent/...` and the repo has no `@/*` alias (or uses `src/`), adjust those imports.

## 2. Install pinned dependencies

- [ ] `npm install --save-exact mcp-handler@2.4.0 @modelcontextprotocol/server@2.4.0 zod@4.6.7`
- [ ] Do not install `@modelcontextprotocol/sdk`. `npm ls zod` shows a single deduped version.
- [ ] If the app uses `cacheComponents` (Next 16): delete the `dynamic`/`revalidate` exports from `app/agent/v1/**` and `app/mcp/**` (`caspeco-api/DEPENDENCIES.md`).
- [ ] `npx tsc --noEmit` and `npx next build` locally.

## 3. Apply patches, blockers first

Rollout order from the patch guide.

**Release 1 (with the package)**
- [ ] **Patch 1 (blocker)**: `isAgentPath()` + file-like early returns at the top of `middleware.ts` / `proxy.ts`. `GET /agent/v1` is served by the package's `app/agent/v1/route.ts` (308 to `/agent/v1/index.json`).
- [ ] **Patch 2 (blocker)**: `git rm public/llms.txt` (the build fails with a public/route conflict otherwise).
- [ ] **Patch 3c**: reject unknown `lang` with `notFound()` in `app/[lang]/layout.tsx` (required by patch 1's file-like rule).
- [ ] **Patch 4**: Vercel Firewall (step 7), before or together with the production deploy.
- [ ] **Patches 5, 6, 9, 11**: discovery `<link>` tags (adds `rel="ard"`, the Lighthouse fix), robots.txt (`Disallow: /` for GPTBot, ClaudeBot, anthropic-ai, Claude-Web, CCBot, Google-Extended, Applebot-Extended and Meta-ExternalAgent, `Content-Signal` and `Disallow: /api/` in every group, per `robots-addition.txt` and patch 6; the source is `public/robots.txt` or a route handler, not necessarily `app/robots.ts`), `<html lang>` BCP 47, six `/agent` URLs in the sitemap.

**Release 2**
- [ ] **Patches 3a/3b** (real 404 status, branded 404), **7** (FAQ answers in HTML, clean JSON-LD), **8** (hreflang in metadata and sitemap), **10** (Organization/WebSite/Article JSON-LD).

**With the content team (WordPress / templates)**
- [ ] **Patches 12, 13, 14** (developer portal link, broken links and duplicates, SEO hygiene).
- [ ] **Patch 15** (WebMCP tool) only if Caspeco wants it.

## 4. Environment variables (Vercel, per environment)

Names and meaning: `caspeco-api/.env.example`. Set in Project Settings > Environment Variables. Mark secrets Sensitive. Never commit real values.

| Variable | Preview | Production | Notes |
|---|---|---|---|
| `AGENT_LEADS_WP_ENDPOINT` | WP staging endpoint, or leave unset | `https://<wp-backend-host>/wp-json/caspeco-agent/v1/demo-request` | Must be `https://` (redirects are refused). Unset, empty or a placeholder containing `<` gives 503 `not_configured` |
| `AGENT_LEADS_HMAC_SECRET` | its own secret | its own secret | `openssl rand -hex 32`; min 32 chars; must equal the WP plugin secret of that environment |
| `AGENT_LEADS_ENABLED` | `true` | `true` | `false` is the kill switch |
| `AGENT_RATE_LIMIT_SALT` | random value | random value | `openssl rand -hex 32`. Salt for the HMAC-SHA256 keys of the rate limiter (IP and email). Falls back to `AGENT_LEADS_HMAC_SECRET` when unset. Set it so keys stay stable if the lead secret is rotated |
| `AGENT_HUBSPOT_ENABLED` | `false` | `true` only after step 6 | Optional |
| `AGENT_HUBSPOT_FORM_GUID` | - | form GUID | Needed with HubSpot |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | optional | recommended | Shared rate limit; otherwise per-instance memory |

- [ ] Function region (R-08a): set **Vercel Function Region** to `arn1` (Stockholm) or `fra1` (Frankfurt) in Project Settings > Functions, so lead data does not pass through the US default (`iad1`). This project setting is the only region control: the package does not use the per-route `preferredRegion` export, which Next 16 deprecates. Check the deployment's function region in the Vercel dashboard after the first deploy.
- [ ] Variables set for Preview and Production; use separate secrets and a separate (or test) WP recipient for Preview.
- [ ] Redeploy after changing variables (they are read at runtime but a new deployment guarantees pickup).

## 5. WordPress plugin `caspeco-agent-leads`

On the backend WordPress host (production; staging first if available).

- [ ] Zip the `caspeco-agent-leads` folder, Plugins > Add New > Upload, activate (PHP 7.4+, WP 6.0+).
- [ ] Settings > Caspeco Agent Leads: set the **default recipient** (e.g. `info@caspeco.se` if Caspeco confirms; there is no built-in default).
- [ ] Optional **per-country recipients** (SE, NO, FR, BE, NL); other countries use the default.
- [ ] **Generate / rotate secret** (plugin 1.1.0 stores it in its own option `caspeco_agent_leads_secret`, autoload off; existing values are migrated), copy it (shown once) into Vercel as `AGENT_LEADS_HMAC_SECRET`. Or define `CASPECO_AGENT_LEADS_SECRET` in `wp-config.php` (the constant still wins over the stored value) and use the same value in Vercel.
- [ ] **After every rotation:** confirm the settings page shows **no error notice** (the plugin reads the value back and shows an error if it does not match what it generated), then run the signer against the endpoint with the new secret: `AGENT_LEADS_HMAC_SECRET=<new> node tools/sign-test-request.mjs <endpoint> --send` and expect **202**. Then run it with `--repeat` and expect **202 twice and exactly one email** (the plugin ignores a repeated `lead_id` for 600 s).
- [ ] Tick **Enable**, save. Copy the endpoint URL shown on the page into `AGENT_LEADS_WP_ENDPOINT`.
- [ ] **Send test email**; confirm it arrives (check spam; use a reliable SMTP plugin if it does not).
- [ ] **Reachability (R-08b):** from outside the network, `curl -i -X POST <wp endpoint> -H 'Content-Type: application/json' -d '{}'` must return **401 JSON with `invalid_signature`**. A 403 HTML page, a 404 or a login page means a WAF, security plugin, basic auth or REST restriction is blocking the route; allow `/wp-json/caspeco-agent/v1/` before go-live.
- [ ] **Mail delivery (R-08c):** configure an **authenticated SMTP plugin** with a From address on a domain that has SPF, DKIM and DMARC set up, so lead emails are not rejected or sent to spam. Then repeat **Send test email**.
- [ ] The client IP is signed inside the request body (`client_ip`); WP prefers it over `X-Forwarded-For`, so no proxy setting is needed for the throttle. Limits (filterable): 2 leads per email per 24 h, 30 per IP per 10 minutes.
- [ ] Optional signed test: `tools/sign-test-request.mjs` in the repository (it is no longer inside the plugin; see [docs/TESTING.md](docs/TESTING.md)). It sends a real email when run with `--send`; add `--repeat` for the dedupe test and `--client-ip <ip>` to set the signed client IP.

## 6. Optional: HubSpot

- [ ] In HubSpot portal 144556501 create a form "AI agent demo request" with exactly the properties `firstname, lastname, email, phone, company, country, message`.
- [ ] **Consent text needs legal approval (R-11).** The wording in `HUBSPOT_CONSENT_TEXT` (`lib/agent/hubspot.ts`) must be approved by Caspeco legal before `AGENT_HUBSPOT_ENABLED=true`. The consent block (`legalConsentOptions`) is sent only when the agent supplies `agent_context.consent_statement` (the user's own instruction, quoted in the stored text); without it HubSpot receives no consent claim. No `ipAddress` is sent for MCP leads.
- [ ] Set `AGENT_HUBSPOT_FORM_GUID` and `AGENT_HUBSPOT_ENABLED=true` (Production, after a Preview test). WordPress email stays the primary path; HubSpot failures are logged and never fail the request.

## 7. Vercel Firewall (patch 4)

Dashboard > Project > Firewall > Configure. Order matters.

- [ ] **Rule A** "Agent demo request rate limit": Path equals `/agent/v1/demo-request.json` AND Method equals `POST` -> Rate limit, fixed window 60 s, 5 requests, key IP, action Deny.
- [ ] **Rule B** "Agent layer bypass" (Bypass): Path starts with `/agent/v1/` OR equals `/mcp` OR starts with `/mcp/` OR starts with `/.well-known/` (Vercel Firewall only; the site middleware bypass is narrower) OR equals `/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/openapi.json`, `/api-catalog.json`, `/robots.txt`, `/sitemap.xml`.
- [ ] Optional **Rule C**: Path equals `/mcp` AND Method `POST` -> rate limit 60 s / 300 / IP, placed before B.
- [ ] AI Bots managed ruleset Off or Log; Attack Challenge Mode off. Publish the changes.

## 8. Deploy to Preview and verify

- [ ] Push the branch; wait for the Preview build to pass (a failure naming `llms.txt` means patch 2 is missing).
- [ ] Preview protection: if Vercel Authentication is on, use a protection-bypass token or disable it for the test (agents and the smoke test cannot pass a login page).
- [ ] `node tools/smoke-test.mjs --base-url $PREVIEW` (or `tools/smoke-test.sh --base-url $PREVIEW`, `tools\smoke-test.ps1 -BaseUrl $PREVIEW`). Expect all pass; `skip` for the real submission. It also checks the CORS origin on `demo-request.json`, `no-store` on GET `/mcp`, that a filled honeypot returns 202 (503 if leads are not configured yet), that `/mcp` answers 403 to an unknown browser `Origin`, and that `lang=constructor` gets 400.
- [ ] Once, with the Preview configured to a **test recipient**: `node tools/smoke-test.mjs --base-url $PREVIEW --allow-lead-test`. A `429` on this step is a **warning** (rate limited): wait 60 s and rerun. Expect `202` and `caspeco-lead-YYYY-XXXXXXXX`; confirm the email arrived at the test recipient (and the HubSpot record, if enabled).
- [ ] `node tools/validate-package.mjs --base-url $PREVIEW` (add `--strict` to fail on warnings). Expect 0 errors.
- [ ] Open the six agent pages; check `<html lang>`, hreflang, the agent page renders `<article id="agent-page">`, not a second `<main>`, and that `/sv/agent` redirects 301 to `/agent`.
- [ ] Curl checks from patches 1, 3, 5, 6 (see [docs/TESTING.md](docs/TESTING.md)).

## 9. Production

- [ ] Confirm production env vars and the production WP plugin are configured (steps 4-6) and Firewall rules published (step 7).
- [ ] Promote the Preview (or merge) to production.
- [ ] Re-run smoke test and validate-package against `$PROD`. Run `--allow-lead-test` once more only if the recipient mailbox owner agrees to receive a test lead.

## 10. After-launch evidence

- [ ] PageSpeed Insights on `https://www.caspeco.com/`, mobile and desktop: expect **Agentic Browsing 4/4** (`ard-schema` passes). Other categories should not regress (baseline mobile 82/94/96/92, desktop 94/94/96/92).
- [ ] Re-run the ChatGPT question "Is caspeco.com LLM/AI/Agent friendly?" and compare with the 2026-12-02 answer (discovery, FAQ answers, actions).
- [ ] Save before/after in `agenticweb/`: PageSpeed report links and screenshots, ChatGPT share link and screenshots, smoke-test output, the date and the deployed commit.
- [ ] Submit the new `/agent` URLs and sitemap in Google Search Console and Bing Webmaster Tools.

## 11. Post-launch monitoring

- [ ] First 48 hours: Vercel runtime logs filtered to `/agent/v1`, `/mcp` (5xx, 429, 403 counts) and JSON log events `demo_request_received`, `demo_request_rejected`, `demo_request_rate_limited`, `demo_request_forward_failed`, `demo_request_error`, `demo_request_wp_signature_rejected`, `hubspot_submit_failed`, `rate_limit_backend_error`, `agent_api_error`, `mcp_tool_error`, `mcp_handler_error`; the logs hold no personal data.
- [ ] Weekly for a month: smoke test run (cron or manual), mailbox check that leads arrive, Firewall "denied" counts for rule A.
- [ ] Monthly: data refresh ([docs/DATA-MAINTENANCE.md](docs/DATA-MAINTENANCE.md)); rerun PageSpeed after large site releases.
- [ ] Watch for new Next.js or `mcp-handler` releases (2.5.0 exists; take it after use elsewhere) and re-run `tsc`, build and smoke test on upgrade.

## 12. Rollback

| Situation | Action |
|---|---|
| Any regression after promote | Vercel > Deployments > previous production deployment > Promote (Instant Rollback) |
| Only the lead action misbehaves | Set `AGENT_LEADS_ENABLED=false` and redeploy (endpoint and MCP tool answer 503); or untick Enable in the WP plugin settings. Everything else keeps working |
| Leaked or suspect secret | Rotate in WP (Generate / rotate secret) and update `AGENT_LEADS_HMAC_SECRET` in Vercel immediately; redeploy |
| Agent routes break the site routing | Revert patch 1 only if the cause is the middleware change; note the agent layer is then unreachable again (`/.well-known/ard.json` returns HTML) |
| Need to remove the layer entirely | Revert the merge commit (restores `public/llms.txt`, removes routes and dependencies); the WP plugin can stay deactivated; remove the Firewall rules and env vars |
