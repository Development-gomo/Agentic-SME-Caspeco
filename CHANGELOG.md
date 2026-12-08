# Changelog: Caspeco Agentic Web

| Version | Date | Summary |
|---|---|---|
| **1.0.0** | 2026-12-08 | Standalone Next.js 16 app (own Vercel project, Root Directory `caspeco-api`) behind `www.caspeco.com`; main-site kit `caspeco-site/`; `DEPLOYMENT.md`; client IP header and diagnostics token; smoke test modes |
| (pre-1.0) | 2026-12-07 | Restructure to the runbook file set, second review fixes V-01..V-07 (see `docs/REVIEW-LOG.md`) |
| (pre-1.0) | 2026-12-04 | First complete package: copy-in files for Caspeco's Next.js app, WordPress plugin 1.1.0, tools, docs |

Every release gets a version here, a bump in `caspeco-api/package.json` (`npm version <minor|patch> --no-git-tag-version`), a branch `release/YYYY-MM` and an annotated tag `vX.Y.Z`. See DEPLOYMENT.md section 10.

## 1.0.0 — 2026-12-08

Conversion from "copy files into Caspeco's repo" to a standalone app. Agent data, text routes and JSON API contracts are unchanged: the root reference copies (`ai.txt`, `llms.txt`, `api-catalog.json`) and all non-agent-page files in `preview/` are byte-identical to before. WordPress plugin stays at 1.1.0.

### Added

- **Standalone app.** `caspeco-api/` is a complete Next.js 16.4.6 app (`caspeco-agent` 1.0.0, Node 22.x) with its own `package.json`, exact-pinned dependencies, `package-lock.json`, `tsconfig.json`, `next.config.mjs`, root and `[lang]` layouts, `not-found.tsx` and `public/robots.txt` (`Disallow: /`: the agent project's own domain is not a public site). It is the Root Directory of the Vercel project `caspeco-agent`.
- **Scripts:** `npm test` (next typegen, `tsc --noEmit`, `validate-package --strict`), `npm run build`, `npm start`, `npm run smoke`, `npm run validate`.
- **`/agent-static` asset prefix** (`assetPrefix`), so the agent page's JS and CSS are fetched through www without clashing with the main site's `/_next/static`.
- **Agent page shell.** `app/[lang]/layout.tsx` renders `<html lang>` (BCP 47), the four discovery `<link>` tags (`ard`, `api-catalog`, `service-desc`, llms.txt alternate) and the `<main>` that Caspeco's layout used to provide. `next.config.mjs` sends the matching HTTP `Link` header on the six agent pages and redirects `/sv/agent` to `/agent` with 301.
- **Client IP header.** New optional `AGENT_CLIENT_IP_HEADER`: when set, only that header is trusted for the client IP. Without it: on Vercel `x-vercel-forwarded-for`, then `x-forwarded-for`, then `x-real-ip`; elsewhere `x-forwarded-for`, then `x-real-ip`. The first entry is validated as an IP address. The MCP tool uses the same function (the duplicated copy was removed).
- **Diagnostics token.** New optional `AGENT_DIAGNOSTICS_TOKEN` (at least 32 characters, off by default). With the matching `x-agent-diagnostics-token` header, `GET /mcp` adds `X-Agent-Client-IP`, `X-Agent-Client-IP-Source` and `X-Agent-Diag-Headers`. Compared in constant time, never logged. Used once for check L2 in DEPLOYMENT.md, then removed.
- **`caspeco-site/` kit** for the main site: `agent-proxy.mjs` (zero imports: `AGENT_ORIGIN`, path lists, `agentRewrites()`, `isAgentPath()`; usable from `next.config`, `middleware.ts` and `proxy.ts`), `site-jsonld.json` (Organization and WebSite JSON-LD per language, generated) and `README.md`.
- **`DEPLOYMENT.md`** (repository root): what this is, build and run, Vercel project setup, env vars for both projects, main-site changes, WordPress plugin, Firewall for two projects, release steps, checks L1 to L3 before enabling leads, monthly release, rollback and emergency off, monitoring.
- **Patch 0** in `docs/CHANGES-TO-EXISTING-CODE.md`: the `beforeFiles` rewrites to `AGENT_ORIGIN` (blocker). Patches 1, 2, 4, 5, 9, 10, 11 rewritten for the new model; the main-site snippets no longer import `@/lib/agent/*`.
- **Smoke test modes.** `--mode agent|site` (default: site for `https://www.caspeco.com`, otherwise agent), optional `--agent-origin`; wrappers take `-Mode` and `-AgentOrigin` (ps1) or pass the flags through (sh). New checks in both modes: six agent pages have `<html lang>` and `rel="ard"`, `/sv/agent` answers 301, the first `/agent-static/_next/...` asset returns 200, no `vercel.app` or agent origin string in discovery bodies, agent HTML or `Location` headers. Agent mode also requires `Disallow: /` in `robots.txt` and a 404 for unknown pages, and skips `/sitemap.xml`.
- **Validator checks.** `caspeco-api/package.json` exact pins, no `@modelcontextprotocol/sdk`, `engines` and scripts; `caspeco-api/public` free of files that clash with routes; `caspeco-site/agent-proxy.mjs` and `next.config.mjs` contain every agent path and `/agent-static`; every env name in `config.ts` is in `.env.example`; with `--base-url`, `caspeco-site/site-jsonld.json` equals the JSON-LD nodes on the six agent pages.
- **`tools/export-site-jsonld.mjs`**: writes `caspeco-site/site-jsonld.json` from the running agent pages.
- Verification record: see docs/TESTING.md section 2a and docs/REVIEW-LOG.md.

### Changed

- The package is no longer copied into Caspeco's repository. Caspeco's main site gets only the kit, the rewrites and the smaller patches; `AGENT_ORIGIN` is its only new variable.
- All agent environment variables and secrets live on the agent project only.
- Next.js is pinned to **16.4.6** for the app (Next.js 15 is no longer tested for the app; the main site may still run `middleware.ts` on 15 or `proxy.ts` on 16).
- `preview/agent-page-*.html` are re-rendered from the standalone app (real `<html lang>`, discovery links, `/agent-static` assets).
- Release routine: version bump, `CHANGELOG.md` entry, `release/YYYY-MM` branch and tag; the main project's CDN cache is purged after each agent release; `caspeco-site/site-jsonld.json` is re-exported when `agent-data/company.json` changes.
- Docs rewritten for the new model: README, ARCHITECTURE, TESTING, DATA-MAINTENANCE, SECURITY-AND-PRIVACY, DEPENDENCIES, the agent page README and `preview/README.md`.
- `.gitignore`: `.vercel/`, `*.tsbuildinfo`, `out/`.

### Removed

- `caspeco-api/lib/agent/passthrough.ts` (the passthrough now lives in `caspeco-site/agent-proxy.mjs`; the `AGENT_PASSTHROUGH_*` constants stay in `config.ts` with updated comments).
- `static/` (the static `ard.json` alternative; the route is the only source now) and the validator's check of that static copy.
- `DEPLOYMENT-CHECKLIST.md` (its content is merged into `DEPLOYMENT.md`).
- The copy-in install path for Caspeco's Next.js 15 app and the `cacheComponents` and `resolveJsonModule` notes.
