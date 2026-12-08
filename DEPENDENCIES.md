# Dependencies of the agent app

`package.json` (repository root) is the app's own manifest (`caspeco-agent` 1.0.0, private, Node 22.x). Install with `npm ci`; the lockfile is `package-lock.json`. Every version is pinned exactly (no `^` or `~`); the package validator in [tools/](https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12/tools) checks that. Nothing from this repository is installed on the main site (www.caspeco.com).

```bash
npm ci
npm ls zod        # must show a single version (4.6.7, deduped)
npm audit --omit=dev   # 0 vulnerabilities on 2026-12-08; check on every release
```

## Pins

| Package | Version | Kind | Why |
|---|---|---|---|
| `next` | **16.4.6** | dependency | The framework (App Router, Turbopack build). The only tested version of the app; Next.js 15 is no longer tested for it |
| `react`, `react-dom` | **19.3.1** | dependency | Required by Next 16 |
| `mcp-handler` | **2.4.0** | dependency | Vercel's MCP adapter. Turns the `caspeco` MCP server into a Web-standard `(Request) => Response` handler mounted at `app/mcp/route.ts`. 2.x is stateless, needs no Redis, serves MCP protocol 2026-07-28 natively and falls back to stateless Streamable HTTP for 2025-era clients. 2.5.0 exists; take it after it has had some use |
| `@modelcontextprotocol/server` | **2.4.0** | dependency | Required peer of `mcp-handler` 2.x (MCP SDK v2: `McpServer`, `registerTool`). Replaces `@modelcontextprotocol/sdk` 1.x. Do **not** also install `@modelcontextprotocol/sdk` |
| `zod` | **4.6.7** | dependency | Validation for the demo request and the MCP tool input schemas (MCP SDK v2 needs zod `^4.2`). Keep one copy in the bundle (`npm ls zod`) |
| `typescript` | **5.9.3** | devDependency | Strict type check (`npm run typecheck`) |
| `@types/node` | **22.20.7** | devDependency | Node 22 types |
| `@types/react` | **19.3.3** | devDependency | React types |
| `@types/react-dom` | **19.3.0** | devDependency | React DOM types |

No other runtime dependencies. Everything else uses Node built-ins (`node:crypto` for HMAC, lead ids, key hashing and the diagnostics-token compare; `node:net` for IP validation) and `fetch`. The smoke test and validator in [tools/](https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12/tools) (full package, branch `release/2026-12`) need Node 20+ and no packages.

## Scripts

| Script | Runs |
|---|---|
| `npm run dev` | `next dev` |
| `npm run build` | `next build` |
| `npm start` | `next start` |
| `npm run typecheck` | `next typegen && tsc --noEmit` |
| `npm test` | `npm run typecheck` only |

The smoke test and the package validator are not part of this repository; they live in [tools/](https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12/tools) on branch `release/2026-12`.

## Not needed (by design)

| Package | Why we do not use it |
|---|---|
| `@modelcontextprotocol/sdk` 1.x | Only for `mcp-handler` 1.x. The 1.x options `basePath`, `disableSse`, `maxDuration`, `redisUrl` were removed in 2.0: the route is simply mounted at `app/mcp/route.ts`, and the timeout is the route segment export `export const maxDuration = 60`. |
| `@upstash/ratelimit`, `@upstash/redis` | `lib/agent/rate-limit.ts` talks to Upstash Redis over its REST API with plain `fetch` (same weighted sliding-window algorithm as `@upstash/ratelimit`'s `slidingWindow`). An optional *dynamic import* of a package that may not be installed breaks Turbopack/webpack bundling and Vercel output tracing, so the adapter is dependency-free. If Caspeco prefers the SDKs anyway, the tested versions are `@upstash/ratelimit@2.2.1` and `@upstash/redis@1.41.0`. |
| `redis` | `mcp-handler` 2.x is stateless and never uses Redis. |

## Environment variables

Set on the **agent** Vercel project (see [DEPLOYMENT.md](https://github.com/Development-gomo/Agentic-SME-Caspeco/blob/release/2026-12/DEPLOYMENT.md) section 4); `.env.example` is the complete template and `ENV` in `lib/agent/config.ts` is the only place the code reads them. The main site needs only `AGENT_ORIGIN`.

| Variable | Required | Purpose |
|---|---|---|
| `AGENT_LEADS_WP_ENDPOINT` | for leads | WordPress plugin endpoint, e.g. `https://<wp-backend-host>/wp-json/caspeco-agent/v1/demo-request`. Unset → demo requests answer 503 `not_configured`. |
| `AGENT_LEADS_HMAC_SECRET` | for leads | Shared secret with the `caspeco-agent-leads` plugin (HMAC-SHA256 over `timestamp + "." + body`). Long random string. |
| `AGENT_LEADS_ENABLED` | no | Set to `false` to switch the demo-request action off (503) without removing the config. |
| `AGENT_RATE_LIMIT_SALT` | no | Salts the HMAC-SHA256 keys of the rate limiter. Unset → falls back to `AGENT_LEADS_HMAC_SECRET`; a dedicated value means rotating the HMAC secret does not reset the counters. Secret; e.g. `openssl rand -hex 32`. |
| `AGENT_HUBSPOT_ENABLED` | no | `true` to also submit each accepted lead to the HubSpot Forms API (portal 144556501, eu1). |
| `AGENT_HUBSPOT_FORM_GUID` | with HubSpot | GUID of a HubSpot form that has the fields `firstname, lastname, email, phone, company, country, message`. |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | recommended | Shared rate-limit store (Vercel KV's `KV_REST_API_URL` + `KV_REST_API_TOKEN` also work). Unset → best-effort in-memory limit per instance; the WP plugin applies the same two limits (2 per 24 h per email and 30 per 10 minutes per IP). Needed before leads go on (check L3). |
| `AGENT_CLIENT_IP_HEADER` | no | The one header trusted for the client IP. Unset → on Vercel `x-vercel-forwarded-for`, then `x-forwarded-for`, then `x-real-ip`. Set only if check L2 shows the default picks the wrong address. |
| `AGENT_DIAGNOSTICS_TOKEN` | no | At least 32 characters; enables the client-IP diagnostic headers on `GET /mcp` for a request carrying `x-agent-diagnostics-token`. Set only during check L2, then remove. Secret. |

## Next.js notes

- `next.config.mjs` sets `assetPrefix: '/agent-static'` (the app is served behind www, whose own `/_next/static` must not clash), `poweredByHeader: false`, `outputFileTracingRoot` and `turbopack.root` to the repository root (the folder next.config.mjs is in), the `/sv/agent` 301, the `/agent` → `/sv/agent` rewrite and the discovery `Link` header on the six agent pages. `public/` holds only a `robots.txt` that disallows everything; never add `llms.txt`, `ai.txt`, `api-catalog.json`, `openapi.json`, `sitemap.xml` or `.well-known/*` there (the routes serve them).
- The dynamic and JSON API routes (`mcp`, `demo-request.json`, `[resource]` and `[resource]/[id]`) use `export const runtime = 'nodejs'`. The discovery and `/.well-known` routes only export `dynamic = 'force-static'`.
- `index.json`, `schema.json`, the `/agent/v1` redirect and the discovery files (including `/.well-known/mcp/server-card.json`) are prerendered (`dynamic = 'force-static'`, GET only: exporting any other method makes a route handler dynamic). Collection and item routes read the query string, so they render per request and are cached by the Vercel CDN through `Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400` (they export no `revalidate`).
- `lib/agent/data.ts` imports `agent-data/*.json` statically, which is what makes Vercel bundle the data.
- Set the agent project's Function Region to an EU region, the same as the www project ([DEPLOYMENT.md](https://github.com/Development-gomo/Agentic-SME-Caspeco/blob/release/2026-12/DEPLOYMENT.md) section 3). The code sets no per-route `preferredRegion`.
