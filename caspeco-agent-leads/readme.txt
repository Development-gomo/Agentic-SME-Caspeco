=== Caspeco Agent Leads ===
Contributors: gomogroup
Tags: leads, rest-api, hmac, email, headless
Requires at least: 6.0
Tested up to: 6.9
Requires PHP: 7.4
Stable tag: 1.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Receives demo requests forwarded by the Caspeco agent layer (Next.js REST API and MCP server) over an HMAC-signed call and emails them to a recipient you configure. Stores nothing.

== Description ==

The Caspeco website exposes an agent layer so AI assistants can submit a demo request on behalf of a user who explicitly asked for one. The Next.js application validates the request and forwards it here. This plugin:

* verifies an HMAC-SHA256 signature and a timestamp,
* re-checks that the user authorized the submission,
* validates and sanitizes every field,
* throttles repeated submissions (per email address, plus a per-IP ceiling),
* ignores repeats of an already processed lead id (answers 202 again, no second email),
* sends a plain-text email (in English) to the configured recipient, with Reply-To set to the person who asked for the demo.

The plugin has no database tables. Lead data is never stored in WordPress and personal data is never written to logs. The only state is two options (settings and shared secret) and short-lived transients named by hashes or lead ids.

== Installation ==

1. Upload the `caspeco-agent-leads` folder to `/wp-content/plugins/` and activate it.
2. Go to Settings > Caspeco Agent Leads.
3. Enter a default recipient email. There is no built-in default; the endpoint stays off until you set one.
4. Click "Generate / rotate secret" and copy the shown value. It is displayed once. If an error notice says the secret could not be saved, do not use the value: check the database and object cache, or define the secret in `wp-config.php` (see Configuration).
5. Tick "Enable" and save.
6. In the agent app's Vercel project (`caspeco-agent`) set `AGENT_LEADS_WP_ENDPOINT` to the endpoint URL shown on the settings page and `AGENT_LEADS_HMAC_SECRET` to the secret.
7. Click "Send test email" to confirm that your site can deliver mail.
8. Optional end-to-end check from a developer machine: `node tools/sign-test-request.mjs <endpoint-url> --send` from the agent package repository (not shipped in this plugin), with `AGENT_LEADS_HMAC_SECRET` set in the environment. Expect `HTTP 202`. It sends a real email.

== Configuration ==

* **Enable**: off by default.
* **Default recipient**: required to enable.
* **Recipients per country**: optional overrides for SE, NO, FR, BE and NL. Other countries use the default.
* **Shared secret**: generate or rotate in the settings page. It is stored in its own option, `caspeco_agent_leads_secret` (not autoloaded), separate from the settings. After a rotation the plugin reads the value back and shows an error notice if it does not match. To keep the secret out of the database, define it in `wp-config.php`; the constant always wins over the stored option and disables the rotate button:

`define( 'CASPECO_AGENT_LEADS_SECRET', 'a-long-random-string-of-at-least-32-characters' );`

Upgrading from 1.0.0: a secret stored inside the old settings array is moved to the new option automatically (on activation, in wp-admin, or on the first lead request). Version 1.0.0 could not save a generated or rotated secret, so if you relied on the button, rotate again after upgrading and update `AGENT_LEADS_HMAC_SECRET` in Vercel.

Rate limits (same defaults as the Next.js layer). The keys are HMAC hashes with `wp_salt( 'auth' )`; no address or email is stored:

* Per email address (lower-cased): 2 per 24 hours. Filters `caspeco_agent_leads_email_rate_limit` (default 2) and `caspeco_agent_leads_email_rate_window` (default 86400 seconds).
* Per client IP: 30 per 10 minutes, a loose ceiling because AI platforms send many users' requests from shared IPs. Filters `caspeco_agent_leads_rate_limit` (default 30) and `caspeco_agent_leads_rate_window` (default 600 seconds).

A filter value below 1 switches that limit off.

== Endpoint contract ==

`POST /wp-json/caspeco-agent/v1/demo-request`

Headers:

* `Content-Type: application/json`
* `X-Caspeco-Timestamp: <unix seconds>`
* `X-Caspeco-Signature: sha256=<hex>` where hex is HMAC-SHA256 of `timestamp + "." + raw request body`, keyed with the shared secret.
* `X-Forwarded-For: <client ip>` (optional, legacy). It is NOT covered by the signature. Used for the IP throttle only when the body has no `client_ip`.

Body (`LeadForwardPayload`): `lead_id` (`caspeco-lead-YYYY-XXXXXXXX`), `received_at`, `channel` (`rest` or `mcp`), `preferred_language`, `user_agent`, `client_ip` (optional; the client IP as seen by Next.js, inside the signed body, preferred for the IP throttle), and `request` with `person`, `company`, `interest` and `agent_context` (`user_authorized_submission` must be `true`).

Success: `202 {"status":"received","lead_id":"..."}`. A repeat of a lead id processed in the last 600 seconds (a retry or a replay of the same signed request) gets the same 202 and no second email.

Errors use the envelope `{"error":{"code":"...","message":"...","details":[{"path":"...","message":"..."}]}}` (`details` only for `validation_failed`):

* 400 `invalid_json`, 400 `validation_failed`
* 401 `invalid_signature` (bad or missing signature, or timestamp more than 300 seconds off)
* 403 `consent_required`
* 429 `rate_limited` (with `Retry-After`; defaults: 2 per 24 hours per email address, 30 per 10 minutes per client IP)
* 502 `upstream_error` (the email could not be sent)
* 503 `not_configured` (plugin disabled, no recipient, or no secret)

A script that signs a sample request for testing is `tools/sign-test-request.mjs` in the agent package repository. It is deliberately not shipped inside the plugin.

== Security notes ==

* Requests are accepted only with a valid HMAC signature over the timestamp and the raw body; comparison uses `hash_equals`. The signed timestamp limits replay to a 300 second window, and a replay of an already processed lead id inside that window sends no second email.
* Use a random secret of at least 32 characters and keep it in `wp-config.php` or the Vercel environment only.
* The settings page requires the `manage_options` capability. Secret rotation and the test email use nonces.
* The secret is shown masked. A newly generated secret is shown once and is held for two minutes in a per-user transient. It is stored in its own option (`caspeco_agent_leads_secret`, not autoloaded) and confirmed by reading it back.
* Header injection is prevented by sanitizing names and subjects to a single line.
* Responses are sent with `Cache-Control: no-store`.
* Lead data is only emailed. Logging (WP_DEBUG only) records the lead id and an outcome keyword, never names, emails or message text.
* Email is not end-to-end encrypted. Use a recipient mailbox you trust and a reliable SMTP setup.

== Frequently Asked Questions ==

= Where are leads stored? =

Nowhere in WordPress. They are emailed and not kept. Keep the email as the record.

= The test email works but leads do not arrive =

Check `AGENT_LEADS_WP_ENDPOINT` (must be the final `https://` URL: the Next.js side refuses redirects and `http://`) and the shared secret on the Next.js side, and enable WP_DEBUG to see outcome lines such as `outcome=sent`, `outcome=duplicate` or `outcome=mail_failed` with the lead id.

== Changelog ==

= 1.1.0 =
* Fix: "Generate / rotate secret" now really saves the new secret. It is stored in its own option, `caspeco_agent_leads_secret`, and read back after saving; a mismatch shows an error notice. A secret stored by 1.0.0 is migrated automatically. Uninstall removes the new option.
* Rate limits: per email address (2 per 24 hours) plus a per-IP ceiling (30 per 10 minutes). The IP comes from the signed `client_ip` body field, with X-Forwarded-For as a legacy fallback. New filters `caspeco_agent_leads_email_rate_limit` and `caspeco_agent_leads_email_rate_window`.
* Duplicate leads: a repeated lead id within 600 seconds gets 202 again without a second email.
* The test signer moved out of the plugin to the repository's `tools/` folder.

= 1.0.0 =
* First release: HMAC-verified demo request endpoint, settings page, per-country recipients, secret generation and rotation, test email, rate limiting.

== Upgrade Notice ==

= 1.1.0 =
Fixes secret rotation (1.0.0 never saved a generated secret). After upgrading, rotate the secret once and copy it into Vercel, unless you define it in wp-config.php.

= 1.0.0 =
First release.
