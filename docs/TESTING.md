# Testing

Set a base URL once. Use the Vercel Preview URL before launch and `https://www.caspeco.com` after. On Windows use Git Bash for the curl examples, or `curl.exe` in PowerShell with the quoting adjusted.

```bash
BASE=https://<preview-host>        # or http://localhost:3000, or https://www.caspeco.com
```

## 1. Local test

Caspeco's repo is not needed to test the package. The package was verified in a scaffold that mimics the site:

1. Create a Next.js app (`create-next-app`, App Router, TypeScript) at 15.5.x or 16.x.
2. Copy `caspeco-api/app`, `caspeco-api/lib`, `caspeco-api/agent-data` in as siblings; run `npm install --save-exact mcp-handler@2.4.0 @modelcontextprotocol/server@2.4.0 zod@4.6.7`.
3. Add what Caspeco's app provides: an `app/[lang]/layout.tsx` (with `<html lang>`, validates `lang`), `app/[lang]/[slug]/page.tsx` and `[...rest]`, and a `middleware.ts` (Next 15) or `proxy.ts` (Next 16) that rewrites non-prefixed paths to `/sv/...` but returns `NextResponse.next()` when `isAgentPath()` is true (patch 1).
4. Static `public/robots.txt` and `public/sitemap.xml` if you want the smoke test's two checks to pass (Caspeco serves its own).
5. `npx tsc --noEmit`, `npx next build`, `npx next start -p 3000`, then:

```bash
node tools/smoke-test.mjs --base-url http://localhost:3000
```

Leave `AGENT_LEADS_*` unset locally: the demo endpoint answers 503 `not_configured` (expected) and the rest works. Copy `caspeco-api/.env.example` to `.env.local` to try the lead path against a WordPress test site.

Next 16 `next build` rewrites `tsconfig.json` (`jsx: react-jsx`, extra `include`); harmless.

## 2. Smoke test

`tools/smoke-test.mjs` is a black-box test of discovery files, `/agent/v1`, the agent pages, MCP and the demo-request consent gate. Node 20+, no dependencies, no secrets. Exit code 0 = required checks passed (warnings allowed), 1 = failure, 2 = bad usage.

| Runner | Command |
|---|---|
| Node (any OS) | `node tools/smoke-test.mjs --base-url $BASE` |
| sh / Git Bash | `tools/smoke-test.sh --base-url $BASE` |
| PowerShell | `.\tools\smoke-test.ps1 -BaseUrl $BASE` |

Flags (`.mjs`; the wrappers pass `--base-url` and `--allow-lead-test`, the PowerShell wrapper uses `-BaseUrl` and `-AllowLeadTest`):

| Flag | Meaning |
|---|---|
| `--base-url URL` | Target (default `http://localhost:3000`) |
| `--allow-lead-test` | Also sends **one real** demo request with test data. Without it no request that could create a lead is ever sent |
| `--timeout ms` | Per-request timeout (default 20000) |
| `--verbose` | Print detail for passing checks |

With `--allow-lead-test` expect `real submission accepted` (202, `caspeco-lead-YYYY-XXXXXXXX`), or `503 not_configured` before WordPress is set up. Point the environment at a **test recipient** first.

**429 is a warning, not a failure.** The consent-gate checks already send several POSTs, so Firewall rule A (5 POSTs per 60 s per IP) or the app limits (per email 2 per 24 h, per IP 30 per 10 min) can answer the lead test or the honeypot test with 429. The smoke test then records `WARN: rate limited (429), rerun after 60 s` and still exits 0. Wait a minute and rerun.

Checks added in this version:

| Check | Expect |
|---|---|
| `GET /agent/v1` | 308 with `Location` ending in `/agent/v1/index.json` |
| `OPTIONS /agent/v1/demo-request.json` and the POST answers | `Access-Control-Allow-Origin: https://www.caspeco.com` and `Vary: Origin` (not `*`) |
| `OPTIONS /agent/v1/products.json` (read endpoints) | `Access-Control-Allow-Origin: *` |
| `GET /mcp` info document | `Cache-Control: no-store` (and `Vary: Accept`); no `Access-Control-Allow-Origin: *` |
| `POST /mcp` and `OPTIONS /mcp` with `Origin: https://evil.example` | **403**, JSON-RPC error `-32000` "Origin not allowed", `no-store` (V-01) |
| `POST /mcp` and `OPTIONS /mcp` with `Origin: https://www.caspeco.com` | 200 / 204, origin echoed in `Access-Control-Allow-Origin`, `Vary: Origin` |
| `products.json?lang=constructor`, `company.json?lang=constructor` | **400** `invalid_lang` (V-02) |
| Filled honeypot (`website_url_confirm`) | silent fake **202** with a lead id, not forwarded, no email; **503** `not_configured` when WordPress delivery is not configured (the honeypot runs after the config check, so it answers like a real request) |
| Discovery list | `/mcp/server-card` is no longer requested (the alias is deleted); only `/.well-known/mcp/server-card.json` |

`smoke-test.ps1` and `smoke-test.sh` only delegate to `smoke-test.mjs`, so all three run the same checks.

Last verified run (2026-12-07, after the second-review fixes): 71/71 checks passed (0 warn, 0 skip) with `--allow-lead-test` on Next 16.4.6 in the scaffold, against an https mock WordPress that verifies the HMAC. (Previous run, 2026-12-04: 65/65 on Next 15.5.29 and 16.4.6.)

A second run with `--allow-lead-test` within 10 minutes still passes, but its real submission is answered from the Next.js dedupe (same lead id as the first run, nothing forwarded): see section 5.

## 3. validate-package

Static checks of data and code layout (ids, cross-references, URLs in `pages.json`, text hygiene, OpenAPI paths versus route folders, discovery routes present).

```bash
node tools/validate-package.mjs                           # data in ../caspeco-api/agent-data
node tools/validate-package.mjs --strict                  # warnings fail
node tools/validate-package.mjs --base-url $BASE          # also check served llms.txt, llms-full.txt, ai.txt
node tools/validate-package.mjs --check-live              # HEAD-check external URLs from the data
node tools/validate-package.mjs --nextjs-dir <path> --data-dir <path> --quiet
```

The OpenAPI check also **cross-checks the handlers**: every documented query parameter must be read by its route handler (a parameter that is documented but never read is an error), and the summary counts how many parameters were matched. A warning is raised when two different ids share an identical description (a copy-paste sign). If `static/.well-known/ard.json` exists, the validator checks that it is a well-formed ARD manifest (each entry has a `urn:air:www.caspeco.com:` identifier, `displayName`, `type` and exactly one of `url`/`data`) and warns when its `updatedAt` is not `DATASET.dateModified`; with `--base-url` it also warns when the copy differs from the served `/.well-known/ard.json`. `agent-data/meta.json` no longer exists and is not checked; the dataset date and version come from `DATASET` in `lib/agent/config.ts`.

It also checks that the package-root reference copies `ai.txt`, `llms.txt` and `api-catalog.json` are byte-identical to the copies in `preview/` and, with `--base-url`, to the served `/ai.txt`, `/llms.txt` and `/api-catalog.json`.

Exit 0 = no errors, 1 = errors, 2 = bad usage. Current state: 0 errors, 0 warnings (confirmed in the final build on 2026-12-04, also with `--base-url`). Use `--nextjs-dir src` style paths when the files live under the repo's `src/`.

## 4. curl: discovery and API

```bash
# Discovery files: expect 200 and the right type, never text/html
for p in /llms.txt /llms-full.txt /ai.txt /openapi.json /api-catalog.json /.well-known/api-catalog \
         /.well-known/ard.json /.well-known/mcp/server-card.json /mcp; do
  printf '%-36s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{content_type}\n' "$BASE$p"; done
curl -sI "$BASE/.well-known/ard.json" | grep -iE '^(x-matched-path|x-nextjs-rewritten-path)'   # no rewritten-path header

# API
curl -s "$BASE/agent/v1/index.json" | head -c 600
curl -s "$BASE/agent/v1/schema.json" | head -c 300
curl -s "$BASE/agent/v1/company.json?lang=en"
curl -s "$BASE/agent/v1/products.json?lang=sv"
curl -s "$BASE/agent/v1/products/product-pos.json?lang=all"
curl -s "$BASE/agent/v1/solutions.json?lang=no"
curl -s "$BASE/agent/v1/industries.json?lang=en"
curl -s "$BASE/agent/v1/integrations.json?lang=no"
curl -s "$BASE/agent/v1/integrations.json?lang=en&category=integration-category-<id>"   # ids from the response
curl -s "$BASE/agent/v1/case-studies.json?lang=fr"
curl -s "$BASE/agent/v1/articles.json?lang=en&limit=5&offset=0"
curl -s "$BASE/agent/v1/faq.json?lang=nl"
curl -s "$BASE/agent/v1/support.json?lang=en"
curl -s "$BASE/agent/v1/pages.json?lang=sv&limit=20"
curl -s "$BASE/agent/v1/search.json?q=bokning&lang=sv"

# Errors use { "error": { "code", "message" } }
curl -si "$BASE/agent/v1/products.json?lang=de"                 # 400 invalid_lang
curl -si "$BASE/agent/v1/company.json?lang=constructor"         # 400 invalid_lang (also __proto__, toString)
curl -si "$BASE/agent/v1/products/product-nope.json"            # 404 not_found
curl -si "$BASE/agent/v1/search.json?q=a"                       # 400 invalid_parameter (query too short)
curl -si "$BASE/agent/v1/search.json?q=bokning&type=page"       # 400 (page is not a search type)
curl -si "$BASE/agent/v1"                                       # 308 -> /agent/v1/index.json
curl -si -X OPTIONS "$BASE/agent/v1/faq.json"                   # CORS preflight, Access-Control-Allow-Origin: * (read endpoints)

# Headers on a JSON response: Cache-Control, Link (service-desc, api-catalog), Content-Language
curl -sI "$BASE/agent/v1/faq.json?lang=en"

# Agent pages
for p in /agent /en/agent /no/agent /fr/agent /frbg/agent /nl/agent; do
  printf '%-12s ' "$p"; curl -s -o /dev/null -w '%{http_code} %{content_type}\n' "$BASE$p"; done
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$BASE/sv/agent"      # 301 -> /agent
curl -s "$BASE/frbg/agent" | grep -oE '<html[^>]*lang="[^"]*"|hreflang="[^"]*"' | sort -u
```

Notes: `/agent/v1` (no `index.json`) is an agent path; `app/agent/v1/route.ts` answers it with a 308 to `/agent/v1/index.json`. Unknown `lang` values return 400, never a silent fallback; `lang` accepts the six languages or `all` (the `LangOrAll` enum in the OpenAPI spec). 4xx error responses are cached `public, s-maxage=60`; 5xx are `no-store`:

```bash
curl -sI "$BASE/agent/v1/products.json?lang=de" | grep -i '^cache-control'      # public, s-maxage=60
curl -sI "$BASE/mcp" -H 'Accept: application/json' | grep -iE '^(cache-control|vary)'   # no-store, Vary: Accept
```

## 5. curl: consent gate and demo request

None of these create a lead except the last one.

```bash
URL="$BASE/agent/v1/demo-request.json"

# Missing consent -> 403 consent_required
curl -si -X POST "$URL" -H 'Content-Type: application/json' -d '{
  "person":{"name":"Test Person","email":"test.person@example.com"},
  "company":{"name":"Test Restaurant AB","country":"SE"},
  "agent_context":{"agent_name":"curl"}}'

# Consent false -> 403 consent_required (or 400)
curl -si -X POST "$URL" -H 'Content-Type: application/json' -d '{
  "person":{"name":"Test Person","email":"test.person@example.com"},
  "company":{"name":"Test Restaurant AB","country":"SE"},
  "agent_context":{"user_authorized_submission":false}}'

curl -si -X POST "$URL" -H 'Content-Type: application/json' -d '{not json'     # 400 invalid_json
curl -si -X POST "$URL" -H 'Content-Type: text/plain' -d 'x'                   # 415
curl -si "$URL"                                                                # 405 (GET)
# Oversized body (>16 KB) -> 413
# Honeypot: a filled "website_url_confirm" gets a silent fake 202 (never forwarded, no email, no rate-limit slot used).
# It is checked after validation and the config check, so an invalid body still gets 400 and an unconfigured site 503.
# It is not in OpenAPI or schema.json.

# Real submission (sends an email to the configured recipient): use a TEST recipient on Preview
curl -si -X POST "$URL" -H 'Content-Type: application/json' -d '{
  "person":{"name":"Test Person","email":"test.person@example.com"},
  "company":{"name":"Test Restaurant AB","country":"SE"},
  "interest":{"products":["product-pos"],"message":"Test, please ignore.","preferred_language":"en"},
  "agent_context":{"user_authorized_submission":true,"agent_name":"curl","consent_statement":"Manual test by a developer."}}'
# 202 {"status":"received","lead_id":"caspeco-lead-YYYY-XXXXXXXX","received_at":"..."}
# 503 not_configured -> env vars or WP recipient/secret/Enable missing, or AGENT_LEADS_ENABLED=false
# 502 upstream_error -> WordPress unreachable, mail failed, or the endpoint redirects / is not https
# 429 -> rate limited (Retry-After): per email 2 per 24 h, per IP 30 per 10 min
#        Denied requests are not counted; waiting Retry-After seconds is enough for the next request.
#        A 502 upstream_error or 503 not_configured from the forward gives the email slot back.

# Dedupe: the same request again within 10 minutes (every field identical; email case-insensitive)
# -> 202 with the SAME lead_id, not forwarded, no second email, no rate-limit slot used.
# Change the message to send a genuinely new request.
```

## 6. MCP

Endpoint `/mcp`, Streamable HTTP, stateless (no session id needed). POST requests must send `Accept: application/json, text/event-stream`. The response may be plain JSON or an SSE `data:` line; strip it for reading.

**Origin check.** curl sends no `Origin` header, so the commands below work unchanged. Browser requests must come from an allowed origin (`https://www.caspeco.com`, `http://localhost:<port>`, `http://127.0.0.1:<port>`); any other `Origin` gets 403 on every method:

```bash
curl -si -X POST "$BASE/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -H 'Origin: https://evil.example' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
# 403 {"jsonrpc":"2.0","error":{"code":-32000,"message":"Origin not allowed"},"id":null}
curl -si -X OPTIONS "$BASE/mcp" -H 'Origin: https://www.caspeco.com' -H 'Access-Control-Request-Method: POST'
# 204, Access-Control-Allow-Origin: https://www.caspeco.com, Vary: Origin
```

```bash
H=(-H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream')

# initialize
curl -s -X POST "$BASE/mcp" "${H[@]}" -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0.0"}}}'

# tools/list -> 14 tools
curl -s -X POST "$BASE/mcp" "${H[@]}" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

# tools/call: read tools take lang
curl -s -X POST "$BASE/mcp" "${H[@]}" -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_company","arguments":{"lang":"en"}}}'
curl -s -X POST "$BASE/mcp" "${H[@]}" -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_product","arguments":{"id":"product-pos","lang":"sv"}}}'
curl -s -X POST "$BASE/mcp" "${H[@]}" -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"search_site","arguments":{"query":"bokning","lang":"sv"}}}'

# consent gate through MCP: result has isError true
curl -s -X POST "$BASE/mcp" "${H[@]}" -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"submit_demo_request","arguments":{"person":{"name":"Test","email":"test@example.com"},"company":{"name":"Test AB","country":"SE"},"agent_context":{"user_authorized_submission":false}}}}'
```

Note the REST parameter `q` is `query` in MCP; item tools take `id`. A plain `GET /mcp` (no `text/event-stream` in Accept) returns a JSON description of the server.

**MCP Inspector** (needs Node):

```bash
npx @modelcontextprotocol/inspector
# UI: Transport "Streamable HTTP", URL $BASE/mcp, Connect, then Tools > List Tools > run get_company {"lang":"en"}.
# CLI mode (check `--help` for your version):
npx @modelcontextprotocol/inspector --cli "$BASE/mcp" --transport http --method tools/list
```

The Inspector runs in a browser on `http://localhost:<port>` and relies on the CORS headers of `/mcp`; localhost and 127.0.0.1 origins (any port) are on the allowlist. A browser client on any other origin is refused with 403 until its origin is added to `MCP_ALLOWED_ORIGINS` in `lib/agent/config.ts`.

## 7. WordPress plugin: signed test request

`tools/sign-test-request.mjs` (in the repository `tools/` folder, **not** inside the plugin since 1.1.0; review finding R-25) builds a sample `LeadForwardPayload` with a signed `client_ip` field, signs it (`sha256=` + HMAC-SHA256 of `timestamp + "." + body`) and prints headers, body and a curl command, or sends it.

```bash
export AGENT_LEADS_HMAC_SECRET='<the secret>'            # or CASPECO_AGENT_LEADS_SECRET; never printed
node tools/sign-test-request.mjs https://<wp-host>/wp-json/caspeco-agent/v1/demo-request                        # print only
node tools/sign-test-request.mjs https://<wp-host>/wp-json/caspeco-agent/v1/demo-request --send                 # sends a REAL email to the recipient
node tools/sign-test-request.mjs https://<wp-host>/wp-json/caspeco-agent/v1/demo-request --send --repeat        # dedupe test: same request twice
node tools/sign-test-request.mjs <endpoint> --send --client-ip 198.51.100.7                                      # set the signed client IP
```

Expect `HTTP 202 {"status":"received","lead_id":"..."}` and an email.

- **Dedupe (`--repeat`):** the same signed request is posted a second time. Expect **202 twice and exactly one email**: WordPress ignores a repeated `lead_id` for 600 s and answers 202 without sending a second email.
- **Reachability:** `curl -i -X POST <endpoint> -H 'Content-Type: application/json' -d '{}'` from outside must return **401 JSON `invalid_signature`**. A 403 HTML page, a 404 or a login page means something in front of WordPress blocks the route.
- Other outcomes: 401 `invalid_signature` (wrong secret, or the timestamp is more than 300 s off: the printed curl is valid for 300 seconds), 503 `not_configured` (plugin disabled, no recipient or no secret), 429 (per email 2 per 24 h, per IP 30 per 10 minutes; WP honours the signed `client_ip`, falling back to `X-Forwarded-For`, which is not signed).
- Negative tests: change one character of the body or signature (401); remove `user_authorized_submission` from the payload and re-sign (403).
- After rotating the secret in WordPress: the settings page must show no error notice (the plugin reads the value back), and the signer with the new secret must return 202.

The test email button on the plugin settings page checks mail delivery alone.

## 8. PageSpeed / Lighthouse

- PageSpeed Insights (https://pagespeed.web.dev/) for `https://www.caspeco.com/`, mobile and desktop. Read the **Agentic Browsing** category: baseline 3/4 (`ard-schema` failing); target **4/4**. Open the failing audit's "Learn more" link if it fails again: Lighthouse prints the exact manifest error. The three WebMCP audits stay "not applicable" unless patch 15 is applied.
- Lighthouse locally: `npx lighthouse https://www.caspeco.com/ --view` (current Lighthouse versions that include the Agentic Browsing category; the category id differs by version, so read it from the report rather than filtering). Add `--preset=desktop` for desktop.
- A Preview URL behind Vercel Authentication cannot be audited; test the production URL or disable protection for the run.
- Save the report link and screenshots next to the 2026-12-02 baseline (`agenticweb/pagespeed-2026-12-02`).

## 9. ARD, OpenAPI, linkset validation

```bash
# ARD manifest: valid JSON, application/json, 7 entries
curl -s "$BASE/.well-known/ard.json" | node -e "const j=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(Object.keys(j))"
curl -sI "$BASE/.well-known/ard.json" | grep -i '^content-type'
curl -s "$BASE/.well-known/ard.json" | head -c 1                              # must print {  (the old failure was an HTML page starting with <)
curl -s "$BASE/" | grep -oE '<link rel="ard"[^>]*>'      # after patch 5

# OpenAPI 3.1 (route files are checked against openapi.json by validate-package)
curl -s "$BASE/openapi.json" -o /tmp/openapi.json
npx @redocly/cli lint /tmp/openapi.json
npx @redocly/cli lint "$BASE/openapi.json"

# RFC 9727 linkset and APIs.json: valid JSON with the right media type
curl -s -D- -o /dev/null "$BASE/.well-known/api-catalog" | grep -i '^content-type'      # application/linkset+json
curl -s "$BASE/.well-known/api-catalog" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).linkset.length+' linkset entries')"
curl -s "$BASE/api-catalog.json" | node -e "JSON.parse(require('fs').readFileSync(0,'utf8'));console.log('ok')"

# Per-request JSON Schema for the demo request body
curl -s "$BASE/agent/v1/schema.json" | node -e "console.log(Object.keys(JSON.parse(require('fs').readFileSync(0,'utf8'))['\$defs']||{}))"
```

Pre-launch, `preview/*.json` and `preview/*.txt` are local renders of these same outputs for comparison.

## 10. Checks from the patch guide

Each patch in `docs/CHANGES-TO-EXISTING-CODE.md` ends with a Verify block: passthrough (1), llms.txt (2), real 404 status (3, run with a Googlebot user agent too), Firewall (4, five invalid POSTs then 429), `<link>` tags (5), robots.txt counts (6: 9 `Content-Signal` lines, 24 `User-agent` lines, one `Disallow: /` group for the 8 training crawlers), FAQ answers in HTML (7), hreflang (8). Run them against the Preview before promoting.
