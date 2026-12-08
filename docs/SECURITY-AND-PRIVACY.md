# Security and privacy

Scope: the agent layer, a standalone Next.js app (`caspeco-api/`: `lib/agent/*`, `app/agent/v1/**`, `app/mcp/**`) deployed as its own Vercel project `caspeco-agent` and reached through `beforeFiles` rewrites on www.caspeco.com (see [../DEPLOYMENT.md](../DEPLOYMENT.md) and section 8), and the WordPress plugin `caspeco-agent-leads` (1.1.0). Only one thing can create personal data: the demo request. Everything else is public, read-only, sourced content.

## 1. Consent gate (3 layers)

A demo request is sent only when the human user explicitly asked an agent to send it.

| Layer | Where | REST (`POST /agent/v1/demo-request.json`) | MCP (`submit_demo_request`) |
|---|---|---|---|
| 1. Instruction | MCP tool description; OpenAPI text; `/ai.txt`, `/llms.txt` and the agent pages' English "agent instructions" | "Call this only after the user explicitly asked", tell the user their details go to Caspeco under its privacy policy, put the user's own instruction in `agent_context.consent_statement` | same |
| 2. Schema | `lib/agent/schemas.ts`: `agent_context.user_authorized_submission` is `z.literal(true)` | Not reached for consent: layer 3 runs first, so missing or false consent gives **403 `consent_required`**, never 400 | The MCP SDK validates the zod input schema **before the handler runs**, so a missing or false flag is rejected as a protocol input error (tool error result). Layer 3 is not reached for that case |
| 3. Server check | `lib/agent/demo-request.ts` (before zod) and again in the WordPress plugin | `user_authorized_submission !== true` gives **403 `consent_required`** | Re-checked in the shared handler (defence in depth); WordPress checks again |

Layers 2 and 3 cannot prove a human asked; they make accidental or lazy submission impossible and leave an auditable flag. Layer 1 is the real control and depends on the agent's behaviour. Hence the rate limits, the dedupe and the no-store, no-log design.

Fields accepted: `person{name,email,phone?,role?}`, `company{name,country(SE|NO|FR|BE|NL|other),industry?,venues?,website?}`, `interest{products?[],message?,preferred_language?}`, `agent_context{user_authorized_submission:true,agent_name?,consent_statement?}`. Body limit 16 KB (413), JSON only (415).

**Honeypot (REST only).** The REST body still accepts an optional `website_url_confirm` string (it is not in the MCP schema and not documented in the OpenAPI spec). If it is filled, the request gets a normal-looking **202** with a fresh lead id (same shape as a real one), and nothing is forwarded, counted against rate limits or logged beyond the event name `demo_request_honeypot`. The check runs **after** schema validation and the leads-configuration check and **before** the rate limits, so a filled honeypot gets exactly the answer a real request would get (400 for an invalid body, 503 when delivery is not configured, otherwise 202). It is silent on purpose: a bot learns nothing from the answer.

**Order of checks** (`lib/agent/demo-request.ts`): consent (403), schema (400), configuration (503), honeypot (fake 202), dedupe (202 with the original lead id), rate limits (429), forward to WordPress.

## 2. Next.js to WordPress: HMAC signing

Each accepted lead is forwarded server to server to `AGENT_LEADS_WP_ENDPOINT` (10 s timeout) with:

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `X-Caspeco-Timestamp` | Unix seconds |
| `X-Caspeco-Signature` | `sha256=` + hex `HMAC-SHA256(secret, timestamp + "." + rawBody)` |
| `X-Forwarded-For` | client IP, **legacy only**: not covered by the signature; WordPress uses it only when the body has no `client_ip` |

The signed JSON body is the `LeadForwardPayload` (`lead_id`, `received_at`, `channel`, `preferred_language`, `user_agent?`, `request`) plus **`client_ip`** (the client IP as resolved by `clientIp()` in `lib/agent/http.ts`, see "Client IP" in section 3; omitted when unknown). Because `client_ip` is inside the signed body, WordPress can trust it for its per-IP throttle.

- WordPress verifies the signature with `hash_equals` over the raw body and rejects timestamps more than **300 s** from its clock (401 `invalid_signature`).
- **Replay and retries.** WordPress remembers each processed lead id for 600 s (transient `caspeco_al_seen_<lead_id>`, set just before `wp_mail`, removed again if the mail fails). A repeat of the same signed request inside the window, whether a retry or a captured replay, gets **202 again and no second email**. Together with the 300 s timestamp window this closes replay.
- **Transport.** `AGENT_LEADS_WP_ENDPOINT` must start with `https://` and must not contain a `<placeholder>`; otherwise the action answers 503 `not_configured`. The forward uses `redirect: 'error'`: a redirect from the WordPress host fails with 502 `upstream_error` and the log reason `redirect`, so the body (PII) and the signature are never re-sent to another URL. Configure the final URL.
- **Secret.** At least 32 random characters (`openssl rand -hex 32`), identical in the agent project on Vercel (`AGENT_LEADS_HMAC_SECRET`) and in WordPress. In WordPress it is stored in its **own option, `caspeco_agent_leads_secret`** (not autoloaded), separate from the settings array, or defined as `CASPECO_AGENT_LEADS_SECRET` in `wp-config.php`, which always wins. A secret stored by plugin 1.0.0 inside the settings array is migrated automatically (on activation, in wp-admin, or on the first lead request). `uninstall.php` deletes the option.
- **Rotation.** WP Settings > Caspeco Agent Leads > Generate / rotate secret. The plugin writes the new value, reads it back and shows an **error notice** (and does not display the value) if it does not match. The value is shown once (also kept for two minutes in a per-user transient). Then set it in Vercel and redeploy. Between the two steps leads fail with 503 `not_configured` (Next.js maps a WordPress 401 to 503). Do the swap in a quiet period, or define the secret via `wp-config.php` and Vercel at the same time. Rotate on staff changes and after any suspected exposure. Note: plugin 1.0.0 never saved a rotated secret (review R-01); after upgrading, rotate once.
- Check after any rotation: `AGENT_LEADS_HMAC_SECRET=<new> node tools/sign-test-request.mjs <endpoint> --send` must return 202 (it sends a real email).
- Clock: keep both hosts on NTP; a skew over 5 minutes breaks every forward.

## 3. Rate limits

Every demo request is counted in two buckets. The **primary** key is the person's email; the **secondary** key is a loose per-IP ceiling. An email key is the right control because MCP requests arrive from the AI platform's shared egress IPs (many ChatGPT or Claude users behind one IP), while abuse is always aimed at a target email.

| Layer | Limit | Key | Notes |
|---|---|---|---|
| Vercel Firewall rule A (patch 4, main project) | 5 `POST /agent/v1/demo-request.json` per 60 s | IP | Deny (429); first line of defence for the REST path through www.caspeco.com (MCP goes through `/mcp`, see rule C). Does not cover direct calls to the agent project's own domain (section 8) |
| Next.js, primary | **2 per 24 hours per email** | HMAC-SHA256 of the trimmed, lower-cased email | REST and MCP. 429 `rate_limited` with `Retry-After` |
| Next.js, ceiling | **30 per 10 minutes per client IP** | HMAC-SHA256 of the client IP | REST and MCP. Checked first, so a flood from one source does not burn email buckets |
| WordPress, primary | 2 per 86 400 s per email (filters `caspeco_agent_leads_email_rate_limit`, `caspeco_agent_leads_email_rate_window`) | HMAC of the lower-cased email with `wp_salt('auth')` | Transients; no email stored |
| WordPress, ceiling | 30 per 600 s per client IP (filters `caspeco_agent_leads_rate_limit`, `caspeco_agent_leads_rate_window`) | HMAC of the signed `client_ip` with `wp_salt('auth')` (fallback: X-Forwarded-For, then REMOTE_ADDR) | Transients; no address stored |
| Optional rule C (main project) | 300 `POST /mcp` per 60 s per IP | IP | Protects the MCP function |

**Where to change the numbers.** Next.js: `DEMO_REQUEST_LIMITS` in `lib/agent/rate-limit.ts` (`perEmail`, `perIp`). WordPress: the class constants `RATE_LIMIT_EMAIL`, `RATE_WINDOW_EMAIL`, `RATE_LIMIT_IP`, `RATE_WINDOW_IP` in `includes/class-rest.php`, or the four filters above (a value below 1 switches that limit off). Keep both sides equal.

**Backends.** With `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or Vercel KV's `KV_REST_API_URL` + `KV_REST_API_TOKEN`), set on the agent project, Next.js keeps a shared sliding window in Redis. Without them it falls back to a best-effort in-memory window per serverless instance; WordPress then is the shared limiter. Because the agent project's own domain can be called without passing the main project's Firewall (section 8), a shared store is part of go-live check L3 ([../DEPLOYMENT.md](../DEPLOYMENT.md)).

**How Next.js counts** (both backends use the same algorithm, the weighted two-window sliding window of `@upstash/ratelimit`):

- **Only allowed requests are counted.** In Redis the check and the increment are one Lua script (`EVAL` over the REST API), so a denied request does not increment the counter, and a client that keeps retrying while limited does not extend its own lock-out.
- **`Retry-After`** is computed from the window weights: after waiting that many seconds the next request is allowed (unless other requests for the same key used the slot meanwhile).
- **Failed delivery gives the email slot back.** When the forward to WordPress fails with 502 `upstream_error` (timeout, network error, redirect, unexpected status) or 503 `not_configured` (WordPress 503, or 401 because the secrets do not match), no lead was delivered, so the per-email slot is decremented again. The per-IP slot stays used. A WordPress 429 or a WordPress validation rejection keeps the slot.

**Dedupe (Next.js).** Next.js creates a new `lead_id` per call, so the WordPress `lead_id` dedupe (section 2) cannot catch an agent that sends the same request twice. Next.js therefore remembers each **delivered** request for **10 minutes** under `HMAC-SHA256(key, "demo-dedupe:" + whole validated request)` (honeypot removed, email trimmed and lower-cased; same key as the rate limits; any changed field, such as a corrected phone number, is a new request and is forwarded), in the same store as the rate limits. An identical request inside that window gets the normal **202 with the original `lead_id`** and is not forwarded or counted again (log event `demo_request_duplicate`). The marker is written only after WordPress accepted the lead, so a failed forward leaves none and a retry is forwarded. Known gap: if Next.js times out while WordPress still sends the email, the retry is forwarded with a new lead id and Caspeco can get a second email (the per-email limit caps this at 2 per 24 h); two identical requests that arrive at the same moment can also both be forwarded. Without Redis the markers are per instance, like the in-memory limits.

**Hashed keys.** Next.js keys are `HMAC-SHA256(key, bucket + ":" + value)` truncated to 128 bits, where the key is `AGENT_RATE_LIMIT_SALT` or, if unset, `AGENT_LEADS_HMAC_SECRET`. A plain hash of an IPv4 address or an email can be reversed by brute force; the keyed hash cannot without the key, so Redis holds no recoverable IPs or emails. A dedicated salt means rotating the HMAC secret does not reset the counters (resetting them is harmless anyway).

**Client IP.** The agent app runs behind www.caspeco.com's rewrite, so the address it sees depends on which request headers survive the proxy hop. `clientIp()` in `lib/agent/http.ts` (also used by the MCP tools) resolves it like this:

| Setting | Headers trusted, in order |
|---|---|
| `AGENT_CLIENT_IP_HEADER` set to a valid header name (for example `x-real-ip`) | only that header |
| `AGENT_CLIENT_IP_HEADER` set to something that is not a valid header name | none: the IP is unknown (source `invalid-config`). Fails closed instead of falling back to headers the operator chose not to trust |
| unset, on Vercel | `x-vercel-forwarded-for`, then `x-forwarded-for`, then `x-real-ip` |
| unset, elsewhere (local `next start`) | `x-forwarded-for`, then `x-real-ip` |

Per header the first comma-separated entry is taken, trimmed, stripped of a port or `[...]` brackets and validated with `node:net` `isIP()`; a value that is not an IP address moves on to the next header. An unknown IP uses the shared rate-limit key `unknown` and is not sent to WordPress (no `client_ip` in the body). The IP feeds the per-IP ceiling, the signed `client_ip` for WordPress and the HubSpot `ipAddress` (REST only); it is never logged.

Whether the default picks the visitor's address behind the rewrite must be proven once on production, before leads are enabled (go-live check L2 in [../DEPLOYMENT.md](../DEPLOYMENT.md)): it must show the tester's own public IP, unchanged when the tester adds spoofed `x-forwarded-for`, `x-real-ip` and `x-vercel-forwarded-for` headers. If it does not, set `AGENT_CLIENT_IP_HEADER` to the header that carries the real address; if no header does, use the documented fallback R2 (the main site's middleware proxies the agent paths itself and adds a client-IP header plus a shared-secret header; [../caspeco-site/README.md](../caspeco-site/README.md) section 7; documented, not built). If another proxy (for example Cloudflare) is ever put in front of Vercel, repeat the check.

**IP diagnostics (off by default).** For that check only, `AGENT_DIAGNOSTICS_TOKEN` can be set on the agent project (at least 32 characters, for example `openssl rand -hex 32`; a shorter value is ignored and diagnostics stay off). A `GET /mcp` that carries the header `x-agent-diagnostics-token` with the same value then gets three extra response headers: `X-Agent-Client-IP` (the IP `clientIp()` picked, or `unknown`), `X-Agent-Client-IP-Source` (the header it came from, `none` or `invalid-config`) and `X-Agent-Diag-Headers` (the raw values of the candidate headers `x-vercel-forwarded-for`, `x-forwarded-for`, `x-real-ip`, `forwarded`, `cf-connecting-ip`, `true-client-ip` and the configured header, each cut to 200 printable characters).

- The token is compared in constant time (`timingSafeEqual` over the SHA-256 digests of both values, so the length does not leak either). A missing or wrong token leaves the response unchanged; `POST /mcp` never carries diagnostics. `GET /mcp` is `no-store`, so the answer is never cached.
- Neither the token nor the IP values are ever logged.
- The headers show the caller only their own addresses, but they also reveal the proxy chain. **Remove `AGENT_DIAGNOSTICS_TOKEN` and redeploy as soon as the check is done**, and treat the token like any other secret (section 6).

## 4. No lead storage, no personal data in logs

- Leads are **not stored** by Next.js or WordPress (no database tables, no files). They are emailed (plain text, English, `Reply-To` = the person) and optionally submitted to HubSpot. The mailbox (and HubSpot, if on) is the only record. WordPress keeps only short-lived transients named by keyed hashes (rate limits) or by lead id (dedupe, 600 s). Next.js keeps only counters and dedupe markers (keyed hash to lead id and time, 10 minutes) in Redis or memory.
- Logs carry event names, `lead_id`, status codes, channel, country/language, rate-limit bucket type and error class only: never names, emails, phone numbers, messages or IP addresses. Rate-limit keys are HMAC-hashed before they reach Redis. WordPress logs (only with `WP_DEBUG`) hold the lead id and an outcome keyword (`sent`, `duplicate`, `rate_limited`, `mail_failed`, ...).
- Responses to POST are `Cache-Control: no-store`; the WP endpoint also sends `no-store`. `GET /mcp` (the info document) is `no-store` too.
- Email is not end-to-end encrypted: use a trusted recipient mailbox and a reliable authenticated SMTP setup (SPF, DKIM, DMARC for the sending domain).

## 5. GDPR notes

- **Controller and basis**: the person asked an agent to send the request, so the data is provided on the person's own initiative to be contacted about a demo. From receipt, Caspeco processes it under its own privacy policy (the mailbox, HubSpot and the sales process are Caspeco's systems). The MCP tool and agent instructions tell agents to inform the user of this before sending.
- **HubSpot consent block**: sent only when the agent supplied `agent_context.consent_statement`. The consent text then quotes that statement ("The user's instruction, as relayed by the AI agent: ..."). Without a statement no consent claim is sent. The base wording (`HUBSPOT_CONSENT_TEXT` in `lib/agent/hubspot.ts`) carries a TODO: **Caspeco legal must approve it before `AGENT_HUBSPOT_ENABLED=true`.** HubSpot's `context.ipAddress` is sent for REST requests only; for MCP the IP is the AI platform's, not the person's, so it is omitted.
- **Data minimisation**: required fields are name, email, company and country only; phone, role, venues, website and message are optional. `user_agent` holds the agent's identifier. The client IP goes to WordPress (signed, for throttling only, never in the email) and is never logged.
- **Region**: set the agent project's Vercel Function Region to `arn1` (Stockholm) or `fra1` (Frankfurt), matching the www project's region if that is one of them ([../DEPLOYMENT.md](../DEPLOYMENT.md), Vercel project setup), so lead PII is processed in the EU and close to the WordPress host instead of Vercel's default US region (`iad1`). The package does not use the per-route `preferredRegion` export, which Next 16 deprecates.
- **Retention**: nothing is retained by the layer. Caspeco sets retention for the inbox and HubSpot per its policy.
- **Data subject contact**: Caspeco publishes the data protection contact `dpo@caspeco.se` (in `support.json`, from the GDPR page). Rights requests go there; since the layer stores nothing, the search scope is the recipient mailboxes and HubSpot.
- **Processors**: Vercel (request handling, logs without personal data), the WordPress host and its mail provider, HubSpot and Upstash if enabled. Caspeco should confirm DPAs are in place. Upstash/KV only ever receives HMAC-hashed keys. Pick EU regions where available.
- Review the privacy policy text so it mentions AI-agent-submitted requests (Caspeco legal decision).

## 6. Secrets handling

- Never commit secrets: `.env.example` has empty values (including `AGENT_LEADS_WP_ENDPOINT`, so a copied file answers 503 `not_configured` rather than failing); real values live in Vercel Environment Variables (mark Sensitive; separate values for Preview and Production) and in WordPress (`wp-config.php` constant preferred over the `caspeco_agent_leads_secret` option).
- **Secrets live on the agent project (`caspeco-agent`) only.** The main project (www.caspeco.com) gets exactly one variable, `AGENT_ORIGIN` (the agent project's production domain), which is not a secret. No HMAC secret, salt, store token or diagnostics token is ever set on the main project or copied into Caspeco's main repository.
- Secrets used by the layer: `AGENT_LEADS_HMAC_SECRET`, optional `AGENT_RATE_LIMIT_SALT`, the Upstash/KV token and, temporarily, `AGENT_DIAGNOSTICS_TOKEN` (section 3; remove after the IP check). The full list of variables is the `ENV` object in `lib/agent/config.ts`, mirrored in `caspeco-api/.env.example`.
- `tools/sign-test-request.mjs` (in the repository, deliberately **not** shipped inside the plugin) reads the secret from the environment and never prints it. Do not paste secrets into tickets or chat.
- The WP settings page needs `manage_options`; rotation and test email use nonces; the secret is shown masked.
- Leaked secret: rotate immediately (section 2) and review the mailbox and the agent project's Vercel logs for unexpected `demo_request_*` events.

## 7. CORS policy

| Endpoint | `Access-Control-Allow-Origin` | Methods | Notes |
|---|---|---|---|
| Read endpoints (`/agent/v1/*.json` GET, discovery files) | `*` | `GET, POST, OPTIONS` (POST answers 405) | Public data, no credentials |
| `POST`/`OPTIONS /agent/v1/demo-request.json` | **`https://www.caspeco.com`**, with `Vary: Origin` | `POST, OPTIONS` | `ACTION_CORS_HEADERS` in `lib/agent/config.ts` |
| `/mcp`, request **without** `Origin` (server-to-server agents, curl) | not sent | `GET, POST, OPTIONS` (`Allow` also lists `DELETE`) | Allowed as before; CORS only matters to browsers, which always send `Origin` on cross-origin requests |
| `/mcp`, `Origin` on the allowlist | **the request's origin, echoed**, with `Vary: Origin` | same | Allowlist `MCP_ALLOWED_ORIGINS` in `lib/agent/config.ts`: `https://www.caspeco.com`, `http://localhost:<any port>`, `http://127.0.0.1:<any port>` (MCP Inspector). Exposes `Mcp-Session-Id`, `Mcp-Protocol-Version` |
| `/mcp`, any other `Origin` | not sent | - | **403**, body `{"jsonrpc":"2.0","error":{"code":-32000,"message":"Origin not allowed"},"id":null}`, `Cache-Control: no-store`, on every method including `OPTIONS`; the MCP handler is never called (log event `mcp_origin_rejected`) |

Every `/mcp` response is `Cache-Control: no-store` and carries `Vary: Origin`.

Why the action is restricted: with `*`, any third-party page could make its visitors' browsers submit leads (with consent hard-coded to `true`), and each visitor's different IP would defeat per-IP limits. No legitimate client needs a cross-origin browser POST: agents call server to server, where CORS does not apply, and the optional WebMCP tool is same-origin.

Why `/mcp` checks `Origin` (second review, V-01): with `*`, a third-party page could make its visitors' browsers call `tools/call submit_demo_request` and so bypass the restriction on `demo-request.json`. The MCP Streamable HTTP specification also says servers MUST validate `Origin` (it protects against DNS rebinding). Unknown origins are blocked outright, not only denied CORS read access, so the request never runs. To allow another browser-based client, add its origin to `MCP_ALLOWED_ORIGINS`.

## 8. Firewall and the two-project trust boundary

**Two projects.** Requests for agent paths reach www.caspeco.com (main Vercel project) first and are forwarded by its `beforeFiles` rewrites to the agent project `caspeco-agent` (patch 0 of [CHANGES-TO-EXISTING-CODE.md](CHANGES-TO-EXISTING-CODE.md)). Each project has its own Firewall, environment variables and logs.

| | Main project (www.caspeco.com) | Agent project (`caspeco-agent`) |
|---|---|---|
| Firewall | Rule A (rate limit `POST /agent/v1/demo-request.json`), optional rule C (`POST /mcp`), rule B (Bypass for the agent paths, including `/agent`, `/:lang/agent` and `/agent-static/`); AI Bots Off or Log | Bot Protection and AI Bots Off or Log (a challenge would hit every proxied request); Attack Challenge Mode only during an attack; IP rate-limit rules mirroring A and C **only after** go-live check L2 has shown real client IPs arrive here, otherwise none |
| Environment | `AGENT_ORIGIN` only | every secret and setting of the agent layer (section 6) |
| Logs | Firewall events, proxy errors | the JSON log events of the agent layer (no personal data) |

**Direct access bypasses the www Firewall.** The agent project's production domain (`*.vercel.app` unless Caspeco adds another) is public: it must be, because the main site's rewrites fetch from it, and Deployment Protection must leave it open. A client that calls it directly skips rules A and C on the main project. What still applies there: the consent gate, schema validation, the app's own limits (2 per 24 h per email, 30 per 10 minutes per IP; shared across instances only with Upstash/KV, so set it, go-live check L3), the Next.js dedupe, WordPress's own limits and dedupe, and agent-project IP rules once L2 allows them. The CORS and `/mcp` Origin rules (section 7) are the same on both hosts, and every absolute URL the app emits is `https://www.caspeco.com/...`, so the agent domain is never advertised. Its `robots.txt` is `Disallow: /`; the canonical robots.txt is the main site's.

General rules (details in patch 4): rule A (rate limit POST) before rule B (Bypass); AI Bots ruleset Off or Log (Deny contradicts robots.txt); Attack Challenge Mode only during real attacks (it runs before custom rules and challenges agents too). Do not add `Disallow` for agent paths in robots.txt.

The main site's middleware lets only the agent's own paths through (`isAgentPath()` from the kit `caspeco-site/agent-proxy.mjs`, patch 1): the six agent pages, the discovery files, `/.well-known/ard.json`, `/.well-known/api-catalog`, `/.well-known/mcp/server-card.json`, `/mcp`, `/mcp/*`, `/agent/v1`, `/agent/v1/*` and `/agent-static/*`, exactly the rewrite sources. Other `/.well-known/*` files keep their current handling on the main site.

## 9. AI policy

- `/ai.txt`: **`Allow-Training: no`**. Allowed: indexing, retrieval/grounding, summarization and citation (cite the canonical URLs). Disallowed: training or fine-tuning on Caspeco content, and submitting demo requests or form data without the person's explicit consent or with invented or third-party personal data.
- robots.txt (patch 6): `Disallow: /` for the training crawlers, **GPTBot, ClaudeBot, anthropic-ai, Claude-Web, CCBot, Google-Extended, Applebot-Extended and Meta-ExternalAgent**. Retrieval, search and user-triggered bots (OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-SearchBot, Claude-User, Bingbot, Applebot and similar) stay allowed. `Content-Signal: search=yes, ai-input=yes, ai-train=no` is in **every** user-agent group, and every named group that allows crawling has `Disallow: /api/`.
- `Content-Signal` and `Allow-Training` are declarations, not access control. The `Disallow: /` rule for the training crawlers is the control that works, and it matches `Allow-Training: no` (review findings R-02 and R-23).
- Disallowing `Google-Extended` does not affect Google Search or AI Overviews (they use Googlebot). It may reduce grounding in Gemini apps. Caspeco can revisit this.

## 10. Incident response

| Event | Action |
|---|---|
| Spam or abuse of the demo request | Lower the Firewall rate (rule A) or the limits in section 3, or set **`AGENT_LEADS_ENABLED=false`** on the agent project and redeploy it: REST and MCP answer 503, the rest of the layer keeps working. Or untick **Enable** in the WP plugin settings (WP answers 503). Either is enough. If the abuse comes straight to the agent project's own domain, see section 8 |
| Duplicate lead emails | Identical requests are already suppressed for 10 minutes in Next.js (log `demo_request_duplicate`), and repeats of one lead id for 600 s in WordPress (WP_DEBUG `outcome=duplicate`). A duplicate with a new lead id means the request differed (message, company), came after a Next.js timeout, or came after 10 minutes; the per-email limit caps it at 2 per 24 h |
| Secret exposed | Rotate (section 2), check the error notice is absent, verify with `tools/sign-test-request.mjs`, check recent leads in the mailbox |
| Leads fail with 502 and log reason `redirect` | `AGENT_LEADS_WP_ENDPOINT` points at a URL that redirects (http to https, old domain, trailing slash). Set the final `https://` URL |
| Wrong data served to agents | Fix `agent-data`, validate, redeploy the agent project (or Instant Rollback of the agent project in Vercel); bump `DATASET.dateModified`; purge the main project's CDN cache |
| Agents blocked by a challenge | Check Firewall mode and rule B order on the main project and Bot Protection on the agent project; look for `x-vercel-mitigated` in responses |
| Diagnostics token left set or exposed | Remove `AGENT_DIAGNOSTICS_TOKEN` from the agent project and redeploy; nothing else depends on it |
| Personal data request or breach | Contact `dpo@caspeco.se`; the layer holds no copies, so search the recipient mailboxes and HubSpot |
| Full removal | Remove the patch 0 rewrites (and `AGENT_ORIGIN`) from the main site and redeploy it; then remove or pause the agent project; deactivate and delete the plugin (`uninstall.php` removes both options and all `caspeco_al_` transients) |
