# Deployment: Caspeco agentic web (v1.0.0, December 2026)

How to set up, release, check, roll back and monitor the agent layer. The code for the main site's side is in [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md) (patches 0 to 15) and [caspeco-site/README.md](caspeco-site/README.md). `<AGENT_ORIGIN>` below is the agent project's production domain (for example `https://caspeco-agent.vercel.app`; the real one is listed under Settings > Domains of the agent project).

## 1. What this is

- **`caspeco-api/` is a standalone Next.js 16 app** (`caspeco-agent` 1.0.0, Next 16.4.6, Node 22.x). It serves the six agent pages (`/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent`), the `/agent/v1` JSON API, the MCP server at `/mcp`, the discovery files (`/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/api-catalog.json`, `/openapi.json`) and three `/.well-known` files (`ard.json`, `api-catalog`, `mcp/server-card.json`). Its JS and CSS live under `/agent-static` (`assetPrefix`).
- **It runs as its own Vercel project, `caspeco-agent`**, owned by Caspeco, with Root Directory `caspeco-api`.
- **www.caspeco.com proxies the agent paths to it** with `beforeFiles` rewrites (patch 0, kit `caspeco-site/agent-proxy.mjs`). Visitors, agents and search engines only ever see `https://www.caspeco.com/...`: the app builds every absolute URL from the fixed `SITE_URL` `https://www.caspeco.com`, never from the request host. Nothing else on the main site changes behaviour.
- **The agent project's own domain is not a public site.** Its `robots.txt` is `User-agent: *` / `Disallow: /`, it has no sitemap, and unknown paths answer 404. The canonical `robots.txt` and `sitemap.xml` stay on the main site.
- **Demo requests** (the only action that handles personal data) are signed and forwarded to the WordPress plugin `caspeco-agent-leads`, which emails them; HubSpot is optional. See [docs/SECURITY-AND-PRIVACY.md](docs/SECURITY-AND-PRIVACY.md).

```text
agent / browser --> www.caspeco.com (main Vercel project)
                      Firewall rules A, B, C
                      middleware/proxy: isAgentPath() -> pass through (patch 1)
                      beforeFiles rewrite -> <AGENT_ORIGIN> + same path (patch 0)
                    --> caspeco-agent (agent Vercel project, Root Directory caspeco-api)
                      Next.js app: pages, /agent/v1, /mcp, discovery files
                      POST demo-request --HMAC--> WordPress plugin caspeco-agent-leads --> email
                                        `--(optional)--> HubSpot Forms API
```

### Before you start

- [ ] Access: Caspeco's Vercel team (admin on both projects, for Firewall and environment variables), the Git repository that holds this package (where Caspeco hosts it: confirm with Caspeco), Caspeco's main-site repository, WordPress admin on the backend host (plugin install).
- [ ] Decisions in hand: lead recipient email (default, optional per country SE/NO/FR/BE/NL); whether HubSpot delivery is wanted (form GUID, legal approval of the consent text); Upstash or Vercel KV for shared rate limiting (needed for check L3).
- [ ] Main-site facts confirmed: `middleware.ts` (Next 15) or `proxy.ts` (Next 16); the `next.config` file and whether `rewrites()` returns an array; `app/[lang]/layout.tsx`; the robots.txt source (`public/robots.txt` or a route handler); the sitemap source (`app/sitemap.ts`); `src/` and the `@/` alias; the www project's Function Region.
- [ ] **List the current `/.well-known/*` responses** (R-24): `curl -sI https://www.caspeco.com/.well-known/security.txt`, `apple-app-site-association`, `assetlinks.json` and any other file the site serves there. Only three agent paths are proxied (`/.well-known/ard.json`, `/.well-known/api-catalog`, `/.well-known/mcp/server-card.json`); everything else under `/.well-known/` keeps its current handling. Recheck the list after go-live.
- [ ] Baseline kept: PageSpeed (mobile and desktop) and the ChatGPT assessment of 2026-12-02 (GO MO keeps them in `agenticweb/pagespeed-2026-12-02` and `agenticweb/chatgpt-share-2026-12-02`; do not overwrite).

## 2. Build and run

```bash
cd caspeco-api
npm ci
npm test            # next typegen + tsc --noEmit, then tools/validate-package.mjs --strict (offline)
npm run build       # next build; the six agent pages are prerendered
npm start           # http://localhost:3000
```

From the repository root, against the running app:

```bash
node tools/smoke-test.mjs --mode agent --base-url http://localhost:3000
node tools/validate-package.mjs --strict --base-url http://localhost:3000
```

- Node 22.x (`engines` in `caspeco-api/package.json`); the tools need Node 20+ and have no dependencies. `npm run smoke -- --mode agent --base-url ...` and `npm run validate` run the same tools from `caspeco-api/`. Windows: `tools\smoke-test.ps1 -Mode agent -BaseUrl http://localhost:3000`; `tools/smoke-test.sh` passes its arguments through.
- Local configuration: copy `caspeco-api/.env.example` to `caspeco-api/.env.local`. Without the WordPress endpoint and secret, demo requests answer 503 `not_configured`; everything else works.
- `npm audit --omit=dev` in `caspeco-api/` should report 0 vulnerabilities; check it on every release.
- Dependencies are pinned exactly (`caspeco-api/DEPENDENCIES.md`); `npm ls zod` must show one version.

## 3. Vercel project setup (agent project)

Create a new project in Caspeco's Vercel team. Do not add the agent app to the www project.

| Setting | Value |
|---|---|
| Project name | `caspeco-agent` |
| Git repository | the repository that holds this package (confirm with Caspeco) |
| Root Directory | `caspeco-api` |
| Framework Preset | Next.js |
| Install Command | `npm ci` |
| Build Command / Output Directory | defaults (`npm run build`, i.e. `next build`) |
| Node.js Version | 22.x |
| Function Region (Settings > Functions) | the **same region as the www project**, so the proxy hop stays short. It must be an EU region, `arn1` (Stockholm) or `fra1` (Frankfurt), so lead data is not processed in the US default `iad1` (R-08a). If the www project runs elsewhere, use `arn1` or `fra1` anyway and confirm with Caspeco. The package sets no per-route `preferredRegion` |
| Production branch | `main` (confirm with Caspeco) |
| Domains | only the default production domain (`caspeco-agent.vercel.app`, or the name Vercel assigns if that one is taken). Never add `www.caspeco.com` or another caspeco.com domain to this project |
| Deployment Protection | must leave the **production domain** reachable without login: the main site's rewrites fetch from it. Protection for preview deployments can stay on |
| Firewall | section 7 |
| Environment variables | section 4 |

After the first deploy:

```bash
curl -s -o /dev/null -w '%{http_code} %{content_type}\n' <AGENT_ORIGIN>/llms.txt   # 200 text/plain (not 401 or a login page)
curl -s <AGENT_ORIGIN>/robots.txt | grep -c '^Disallow: /$'                         # 1
```

Check the function region in the deployment details. The smoke test sends no protection-bypass header, so it can only test a preview deployment while protection is off for it.

## 4. Environment variables

### Agent project (`caspeco-agent`)

All names and meanings are in `caspeco-api/.env.example` (the complete list; code reads them only through `ENV` in `lib/agent/config.ts`). Set them in Project Settings > Environment Variables, mark secrets **Sensitive**, use separate values for Preview and Production, never commit real values, and **redeploy after every change**.

| Variable | Preview | Production | Notes |
|---|---|---|---|
| `AGENT_LEADS_ENABLED` | `true` | `false` until checks L1 to L3 pass (section 9), then `true` | Kill switch: `false` makes REST and MCP answer 503; any other value or unset means on |
| `AGENT_LEADS_WP_ENDPOINT` | WP staging endpoint (test recipient), or unset | `https://<wp-backend-host>/wp-json/caspeco-agent/v1/demo-request` | Must be `https://`; redirects are refused; unset, empty or a `<placeholder>` gives 503 `not_configured` |
| `AGENT_LEADS_HMAC_SECRET` | its own secret | its own secret | `openssl rand -hex 32`; at least 32 characters; must equal the WP plugin secret of that environment |
| `AGENT_RATE_LIMIT_SALT` | random value | random value | `openssl rand -hex 32`. Key for the hashed rate-limit keys; falls back to `AGENT_LEADS_HMAC_SECRET`. Set it so counters survive a secret rotation |
| `AGENT_HUBSPOT_ENABLED` | `false` | `true` only after the HubSpot setup (section 6) | Optional |
| `AGENT_HUBSPOT_FORM_GUID` | - | form GUID | Needed with HubSpot |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | optional | **set before leads go on** (check L3) | Shared rate limits and dedupe across instances; otherwise per-instance memory. `UPSTASH_*` wins when both pairs are set |
| `AGENT_CLIENT_IP_HEADER` | unset | unset; set only if check L2 shows the default picks the wrong address | The one header trusted for the client IP. An invalid header name makes the IP unknown (fails closed) |
| `AGENT_DIAGNOSTICS_TOKEN` | unset | **only during check L2**, then remove and redeploy | At least 32 characters (`openssl rand -hex 32`); shorter values are ignored. Enables the IP diagnostic headers on `GET /mcp` |

### Main project (www.caspeco.com)

| Variable | Environments | Value |
|---|---|---|
| `AGENT_ORIGIN` | Production **and** Preview (and Development) | the agent project's **production** domain, e.g. `https://caspeco-agent.vercel.app`. Never a preview deployment URL. `next.config` reads it at build time, so redeploy www after changing it |

Nothing else. Secrets, the store tokens, `AGENT_CLIENT_IP_HEADER` and the diagnostics token live on the agent project only.

## 5. Main-site changes (www.caspeco.com)

Caspeco's developers apply these in the main site's repository; full code and verify commands are in [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md), the kit is explained in [caspeco-site/README.md](caspeco-site/README.md). Nothing from `caspeco-api/` is copied or installed on the main site.

1. Copy `caspeco-site/agent-proxy.mjs` to the main repo (for example `lib/agent-proxy.mjs`) and set `AGENT_ORIGIN` (section 4).
2. **Patch 0 (blocker)**: `beforeFiles: [...agentRewrites(), ...]` in `next.config` `rewrites()`. If `rewrites()` returns an array, convert it to `{ beforeFiles, afterFiles, fallback }` (the existing entries become `afterFiles`).
3. **Patch 1 (blocker)**: `if (isAgentPath(pathname)) return NextResponse.next();` plus the `FILE_LIKE` early return at the top of `middleware.ts` / `proxy.ts`. Middleware runs before `beforeFiles` rewrites; without this the locale logic rewrites `/llms.txt` to `/sv/llms.txt` and `/agent` to `/sv/agent`. Keep `config.matcher` broad.
4. **Patch 3c** with it (reject unknown `lang`; needed by `FILE_LIKE`), **patch 2** (cleanup: delete the shadowed `public/llms.txt`).
5. The rest in the patch guide's rollout order: 4 (Firewall, section 7), 5, 6, 9, 11 in the same release; 3a/3b, 7, 8, 10 (with `caspeco-site/site-jsonld.json`) next; 12, 13, 14 with the content team; 15 optional.

Proxied paths (`agentRewrites()` returns these 15 rules; destination = `<AGENT_ORIGIN>` + the same path):

| Rewrite source | What it is |
|---|---|
| `/agent`, `/:lang(en\|no\|fr\|frbg\|nl)/agent` | the six agent pages |
| `/agent/v1`, `/agent/v1/:path*` | JSON API |
| `/mcp`, `/mcp/:path*` | MCP server |
| `/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/api-catalog.json`, `/openapi.json` | discovery files |
| `/.well-known/ard.json`, `/.well-known/api-catalog`, `/.well-known/mcp/server-card.json` | agent `/.well-known` files |
| `/agent-static/:path+` | the agent app's JS and CSS |

Not proxied: `/sv/agent` (the main middleware 301-redirects it to `/agent`), `/robots.txt`, `/sitemap.xml`, other `/.well-known/*` files, everything else. **Deploy order: the agent project first, then the main site.**

If check L2 shows that real client IPs do not reach the agent project through the rewrite, the documented fallback R2 replaces the `beforeFiles` rewrites with a middleware proxy that adds a client-IP header and a shared-secret header (caspeco-site/README.md section 7; documented, not built).

## 6. WordPress plugin `caspeco-agent-leads`

On the backend WordPress host (production; staging first if available).

- [ ] Zip the `caspeco-agent-leads` folder, Plugins > Add New > Upload, activate (PHP 7.4+, WP 6.0+).
- [ ] Settings > Caspeco Agent Leads: set the **default recipient** (e.g. `info@caspeco.se` if Caspeco confirms; there is no built-in default).
- [ ] Optional **per-country recipients** (SE, NO, FR, BE, NL); other countries use the default.
- [ ] **Generate / rotate secret** (plugin 1.1.0 stores it in its own option `caspeco_agent_leads_secret`, autoload off; existing values are migrated), copy it (shown once) into the agent project as `AGENT_LEADS_HMAC_SECRET`. Or define `CASPECO_AGENT_LEADS_SECRET` in `wp-config.php` (the constant still wins over the stored value) and use the same value on the agent project.
- [ ] **After every rotation:** confirm the settings page shows **no error notice** (the plugin reads the value back and shows an error if it does not match what it generated), then run the signer against the endpoint with the new secret: `AGENT_LEADS_HMAC_SECRET=<new> node tools/sign-test-request.mjs <endpoint> --send` and expect **202**. Then run it with `--repeat` and expect **202 twice and exactly one email** (the plugin ignores a repeated `lead_id` for 600 s). Update the agent project's variable and redeploy it.
- [ ] Tick **Enable**, save. Copy the endpoint URL shown on the page into `AGENT_LEADS_WP_ENDPOINT`.
- [ ] **Send test email**; confirm it arrives (check spam; use a reliable SMTP plugin if it does not).
- [ ] **Reachability (R-08b):** from outside the network, `curl -i -X POST <wp endpoint> -H 'Content-Type: application/json' -d '{}'` must return **401 JSON with `invalid_signature`**. A 403 HTML page, a 404 or a login page means a WAF, security plugin, basic auth or REST restriction is blocking the route; allow `/wp-json/caspeco-agent/v1/` before go-live.
- [ ] **Mail delivery (R-08c):** configure an **authenticated SMTP plugin** with a From address on a domain that has SPF, DKIM and DMARC set up, so lead emails are not rejected or sent to spam. Then repeat **Send test email**.
- [ ] The client IP is signed inside the request body (`client_ip`); WordPress prefers it over `X-Forwarded-For`, so no proxy setting is needed for its throttle. It is only as good as the IP the agent app sees (check L2). Limits (filterable): 2 leads per email per 24 h, 30 per IP per 10 minutes.
- [ ] Optional signed test: `tools/sign-test-request.mjs` in this repository (not inside the plugin; see [docs/TESTING.md](docs/TESTING.md)). It sends a real email when run with `--send`; add `--repeat` for the dedupe test and `--client-ip <ip>` to set the signed client IP.

### Optional: HubSpot

- [ ] In HubSpot portal 144556501 create a form "AI agent demo request" with exactly the properties `firstname, lastname, email, phone, company, country, message`.
- [ ] **Consent text needs legal approval (R-11).** The wording in `HUBSPOT_CONSENT_TEXT` (`caspeco-api/lib/agent/hubspot.ts`) must be approved by Caspeco legal before `AGENT_HUBSPOT_ENABLED=true`. The consent block (`legalConsentOptions`) is sent only when the agent supplies `agent_context.consent_statement` (the user's own instruction, quoted in the stored text); without it HubSpot receives no consent claim. No `ipAddress` is sent for MCP leads.
- [ ] Set `AGENT_HUBSPOT_FORM_GUID` and `AGENT_HUBSPOT_ENABLED=true` on the agent project (Production, after a Preview test). WordPress email stays the primary path; HubSpot failures are logged and never fail the request.

## 7. Vercel Firewall (two projects)

Full rules, CLI sketch and verify commands: patch 4 in [docs/CHANGES-TO-EXISTING-CODE.md](docs/CHANGES-TO-EXISTING-CODE.md). Dashboard > Project > Firewall > Configure; order matters; publish the changes.

**Main project (www.caspeco.com)**

- [ ] **Rule A** "Agent demo request rate limit": Path equals `/agent/v1/demo-request.json` AND Method equals `POST` -> Rate limit, fixed window 60 s, 5 requests, key IP, action Deny.
- [ ] Optional **Rule C**: Path equals `/mcp` AND Method `POST` -> rate limit 60 s / 300 / IP, placed before B.
- [ ] **Rule B** "Agent layer bypass" (Bypass): Path equals `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent` OR starts with `/agent-static/` OR starts with `/agent/v1/` OR equals `/mcp` OR starts with `/mcp/` OR starts with `/.well-known/` (Firewall only; the middleware passthrough is narrower) OR equals `/llms.txt`, `/llms-full.txt`, `/ai.txt`, `/openapi.json`, `/api-catalog.json`, `/robots.txt`, `/sitemap.xml`.
- [ ] AI Bots managed ruleset Off or Log; Attack Challenge Mode off (only during a real attack).

**Agent project (`caspeco-agent`)**

- [ ] Bot Protection Off or Log; AI Bots managed ruleset Off or Log (every proxied request arrives here; a challenge would cut off all agents).
- [ ] Attack Challenge Mode only during a real attack.
- [ ] IP rate-limit rules: **none until check L2 passes.** After L2 has shown real client IPs on this project, add rules mirroring A and C (same paths and numbers, key IP), so direct calls to `<AGENT_ORIGIN>`, which skip the main project's Firewall, are limited at the edge too.

## 8. Release steps

### First go-live

1. **Agent project.** Create it (section 3), set the variables (section 4) with `AGENT_LEADS_ENABLED=false` on Production, deploy `main` to production.
2. Test the agent project directly:
   ```bash
   node tools/smoke-test.mjs --mode agent --base-url <AGENT_ORIGIN>
   node tools/validate-package.mjs --strict --base-url <AGENT_ORIGIN>
   ```
   Expect all pass (agent mode: `/sitemap.xml` skipped, `/robots.txt` must say `Disallow: /`, an unknown page must be 404, no `vercel.app` or other host in the discovery files, pages or `Location` headers). Among other things the smoke test checks the six agent pages (`<html lang>`, `rel="ard"`, the first `/agent-static/_next/...` asset), the `/sv/agent` 301, the CORS origin on `demo-request.json`, `no-store` on `GET /mcp`, 403 for an unknown browser `Origin` on `/mcp`, 400 for `lang=constructor` and the filled honeypot (503 `not_configured` is expected while leads are off).
3. If `caspeco-site/site-jsonld.json` is missing or `validate-package` reports it as stale: `node tools/export-site-jsonld.mjs --base-url <AGENT_ORIGIN>`, commit, and hand the file to the main-site developers (patch 10).
4. **Main site on a Preview.** Branch with the kit, patches 0, 1, 3c and 2 (plus 5, 6, 9, 11 if they go in the same release); `AGENT_ORIGIN` set for Preview. Then:
   ```bash
   node tools/smoke-test.mjs --mode site --base-url <www preview URL> --agent-origin <AGENT_ORIGIN>
   ```
   If the www preview is behind Vercel Authentication, turn protection off for that test (the smoke test cannot log in).
5. **Firewall** on both projects (section 7), before or together with the main site's production deploy.
6. **Main site to production** (promote the Preview or merge). Then:
   ```bash
   node tools/smoke-test.mjs --mode site --base-url https://www.caspeco.com --agent-origin <AGENT_ORIGIN>
   node tools/validate-package.mjs --strict --base-url https://www.caspeco.com
   ```
7. **Purge the main project's CDN cache** (Vercel dashboard of the www project), so no cached soft-404 or old response is served for an agent path.
8. Open the six agent pages under www: `<html lang>` is BCP 47 (`sv-SE`, `en`, `nb-NO`, `fr-FR`, `fr-BE`, `nl`), there is one `<main>` with `<article id="agent-page">` inside, hreflang links are present, and `/sv/agent` redirects 301 to `/agent`. Run the curl checks of patches 0, 1, 3, 5 and 6 ([docs/TESTING.md](docs/TESTING.md)).
9. Run checks L1 to L3 (section 9), then turn leads on.
10. Collect the go-live evidence (below).

### Every later agent release

1. Optional, when preview protection allows it: `node tools/smoke-test.mjs --mode agent --base-url <agent preview URL>`.
2. Merge to the production branch; when the production deployment is ready: `node tools/smoke-test.mjs --mode agent --base-url <AGENT_ORIGIN>`.
3. `node tools/smoke-test.mjs --mode site --base-url https://www.caspeco.com --agent-origin <AGENT_ORIGIN>` and `node tools/validate-package.mjs --strict --base-url https://www.caspeco.com`.
4. Purge the main project's CDN cache.
5. If `agent-data/company.json` changed: re-export `caspeco-site/site-jsonld.json` and ask the main-site developers to re-copy it (patch 10).

The main site needs no deploy for agent releases, except for a new `site-jsonld.json` or a change to the kit's path list (then re-copy `agent-proxy.mjs` and redeploy www).

### Lead test

Once, with a **test recipient** configured (agent Preview, or Production after L1 to L3 only if the recipient mailbox owner agrees):

```bash
node tools/smoke-test.mjs --mode agent --base-url <URL> --allow-lead-test
```

Expect `202` and a `caspeco-lead-YYYY-XXXXXXXX` id, and confirm the email arrived (and the HubSpot record, if enabled). A `429` on this step is a **warning** (rate limited): wait 60 s and rerun. A second run within 10 minutes is answered from the dedupe (same lead id, no second email).

### Go-live evidence

- [ ] PageSpeed Insights on `https://www.caspeco.com/`, mobile and desktop: expect **Agentic Browsing 4/4** (`ard-schema` passes). Other categories should not regress (baseline mobile 82/94/96/92, desktop 94/94/96/92).
- [ ] Re-run the ChatGPT question "Is caspeco.com LLM/AI/Agent friendly?" and compare with the 2026-12-02 answer (discovery, FAQ answers, actions).
- [ ] Save before/after with the release record (GO MO: in `agenticweb/`): PageSpeed report links and screenshots, ChatGPT share link and screenshots, smoke-test output, the date and the deployed commit or tag.
- [ ] Submit the new `/agent` URLs and the sitemap in Google Search Console and Bing Webmaster Tools.

## 9. Checks before enabling leads (L1 to L3)

Leads stay off on Production (`AGENT_LEADS_ENABLED=false`) until all three pass.

| # | Check | Who |
|---|---|---|
| L1 | **WordPress and recipient.** Plugin installed and enabled, recipient(s) confirmed by Caspeco, secrets identical, reachability 401 `invalid_signature`, signed test 202 and dedupe test (one email), SMTP with SPF/DKIM/DMARC, test email received (section 6). One end-to-end lead test through the agent app with a test recipient (section 8, lead test). | Caspeco developer + recipient mailbox owner |
| L2 | **Real client IP** on the agent project, through www and directly, using the diagnostics token (below). Then remove the token and redeploy. | Developer |
| L3 | **Shared abuse protection.** Upstash or Vercel KV set on the agent project (shared rate limits and dedupe across instances), and/or IP rate-limit rules on the agent project (allowed only after L2). Rules A (and C) published on the main project. Direct calls to `<AGENT_ORIGIN>` skip the main project's Firewall, so the in-memory fallback alone is not enough. | Developer / Vercel owner |

### L2: client IP via the diagnostics token

1. Generate a token (`openssl rand -hex 32`), set it as `AGENT_DIAGNOSTICS_TOKEN` (Sensitive) on the agent project's Production environment, redeploy. Keep it in a local file; never paste it into a ticket or chat.
2. From a machine whose public IPv4 address you know, run:
   ```bash
   TOKEN="$(cat ~/caspeco-diag-token.txt)"
   diag() { curl -4 -s -o /dev/null -D - -H "x-agent-diagnostics-token: $TOKEN" "$@" | grep -i '^x-agent-'; }
   SPOOF=(-H 'X-Forwarded-For: 203.0.113.7' -H 'X-Real-IP: 203.0.113.8' -H 'X-Vercel-Forwarded-For: 203.0.113.9')

   diag https://www.caspeco.com/mcp
   diag "${SPOOF[@]}" https://www.caspeco.com/mcp
   diag <AGENT_ORIGIN>/mcp
   diag "${SPOOF[@]}" <AGENT_ORIGIN>/mcp
   ```
3. **Pass:** in all four answers `X-Agent-Client-IP` is your own public IP, never a `203.0.113.x` value and never a Vercel or proxy address; `X-Agent-Client-IP-Source` names the header used. No `X-Agent-*` headers at all means the token is missing, shorter than 32 characters or wrong.
4. **Fail:** look at `X-Agent-Diag-Headers` (raw values of the candidate headers). If one header carries your real IP and keeps it when you send a spoofed value for that same header, set `AGENT_CLIENT_IP_HEADER` to its name, redeploy and repeat from step 2. If no header qualifies, keep leads off and use fallback R2 (section 5).
5. **Afterwards:** remove `AGENT_DIAGNOSTICS_TOKEN`, redeploy, and confirm `diag https://www.caspeco.com/mcp` prints nothing.

Repeat L2 whenever the proxy path changes (for example a CDN in front of Vercel, or a move to fallback R2).

### Turn leads on

Set `AGENT_LEADS_ENABLED=true` on the agent project's Production environment, redeploy, run `node tools/smoke-test.mjs --mode site --base-url https://www.caspeco.com --agent-origin <AGENT_ORIGIN>` (the honeypot check must now answer 202), and send one real lead test only if the recipient mailbox owner agrees.

## 10. Monthly release

The agent data is refreshed monthly ([docs/DATA-MAINTENANCE.md](docs/DATA-MAINTENANCE.md)); every release gets a version, a changelog entry, a release branch and a tag.

1. Create the branch: `git switch main && git pull && git switch -c release/YYYY-MM`.
2. Refresh or edit the data, review the diff, bump `DATASET.dateModified` in `caspeco-api/lib/agent/config.ts`.
3. Bump the version: `cd caspeco-api && npm version <minor|patch> --no-git-tag-version` (updates `package.json` and `package-lock.json`). Suggested: minor for a monthly data or feature release, patch for fixes only, major for a breaking API change.
4. Add the entry to `CHANGELOG.md` (repository root): version, date, what changed in data, code and docs.
5. `npm ci && npm test && npm run build` and `npm audit --omit=dev` in `caspeco-api/`; `node tools/smoke-test.mjs --mode agent --base-url http://localhost:3000` against `npm start`.
6. If `agent-data/company.json` changed: with the app running locally, `node tools/export-site-jsonld.mjs --base-url http://localhost:3000`, commit `caspeco-site/site-jsonld.json`, and tell the main-site developers to re-copy it.
7. Commit, push the branch, open a pull request to `main`, merge after review.
8. Tag the commit that goes to production and push the tag:
   ```bash
   git tag -a vX.Y.Z -m "caspeco-agent vX.Y.Z (YYYY-MM)" <merged commit>
   git push origin release/YYYY-MM vX.Y.Z
   ```
9. Follow "Every later agent release" (section 8).

## 11. Rollback and emergency off

| Situation | Action |
|---|---|
| Regression after an agent release | Agent project > Deployments > previous production deployment > **Instant Rollback**. The main site needs no change. Purge the main project's CDN cache |
| Only the lead action misbehaves | Set `AGENT_LEADS_ENABLED=false` on the agent project and redeploy (REST and MCP answer 503); or untick **Enable** in the WP plugin settings. Everything else keeps working |
| HubSpot misbehaves | `AGENT_HUBSPOT_ENABLED=false` on the agent project, redeploy; WordPress email continues |
| Leaked or suspect secret | Rotate in WP (Generate / rotate secret), update `AGENT_LEADS_HMAC_SECRET` on the agent project immediately, redeploy (section 6) |
| Diagnostics token left set | Remove `AGENT_DIAGNOSTICS_TOKEN`, redeploy |
| Abuse arriving directly at `<AGENT_ORIGIN>` | Leads off (above); add agent-project Firewall rules (IP rules only after L2; a Deny or rate-limit rule on the demo-request path is always possible) |
| **Emergency off: take the whole agent layer offline now** | Fastest, no deploy: a custom **Deny** rule on the main project's Firewall for the agent paths (patch 0 sources), placed first, published. Durable: remove `...agentRewrites()` from the main site's `next.config` and redeploy www, or Instant Rollback www to a deployment before patch 0. The agent paths then fall back to the main site's own handling (404, or the old soft 404); `/llms.txt` answers 404 if patch 2 deleted `public/llms.txt` (restore it from git if needed) |
| Agent routes break the main site's routing | Revert patch 1 only if the cause is the middleware change; the agent layer is then unreachable again (the middleware rewrites its paths to `/sv/...`) |
| Agent project unavailable (Vercel incident, failed deploy) | Only the proxied paths are affected; the rest of www.caspeco.com keeps working. Instant Rollback of the agent project if a deploy caused it |
| Remove the layer entirely | Main site: remove patches 0 and 1, the kit and `AGENT_ORIGIN`, the agent rules from the Firewall, redeploy. Then delete the agent project (or remove its variables), deactivate the WP plugin (`uninstall.php` removes its options and transients) |

## 12. Monitoring

- **First 48 hours**: the agent project's runtime logs filtered to `/agent/v1` and `/mcp` (5xx, 429, 403 counts) and the JSON log events `demo_request_received`, `demo_request_rejected`, `demo_request_rate_limited`, `demo_request_forward_failed`, `demo_request_error`, `demo_request_wp_signature_rejected`, `hubspot_submit_failed`, `rate_limit_backend_error`, `agent_api_error`, `mcp_tool_error`, `mcp_handler_error`, `mcp_origin_rejected`; the logs hold no personal data. On the main project: Firewall events for rules A to C and errors on the proxied paths.
- **Weekly for a month**: `node tools/smoke-test.mjs --mode site --base-url https://www.caspeco.com --agent-origin <AGENT_ORIGIN>` (cron or manual), a mailbox check that leads arrive, the Firewall "denied" counts of rule A.
- **Monthly**: the data release (section 10); PageSpeed after large site releases; `npm audit --omit=dev`; recheck the `/.well-known/*` list on the main site.
- **On upgrades**: watch for new Next.js and `mcp-handler` releases (2.5.0 exists; take it after it has seen use elsewhere); after an upgrade run `npm test`, `npm run build` and the smoke test in both modes.
- **On proxy changes** (CDN in front of Vercel, new rewrite setup): repeat check L2 before relying on per-IP limits.
