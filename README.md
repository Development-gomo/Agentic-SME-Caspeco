# Caspeco agent

Caspeco's agentic web layer: a standalone Next.js 16 app that makes https://www.caspeco.com/ readable and usable by AI agents.

- `/agent` pages in 6 languages (one machine-readable page per language)
- `/agent/v1` JSON API
- `/mcp` MCP server
- Discovery files: `llms.txt`, `ai.txt`, `api-catalog.json`, `openapi.json` and `/.well-known/*`

It is deployed as its own Vercel project, `caspeco-agent`. It is served under https://www.caspeco.com through rewrites on the main site, so every public URL stays on www.

## Quick start

```bash
npm ci
npm test           # typecheck (next typegen + tsc --noEmit)
npm run build      # next build
npm start          # production server on http://localhost:3000
npm run dev        # development server
```

Without the WordPress variables, demo requests answer 503 `not_configured` and everything else works. Copy `.env.example` to `.env.local` for local settings.

## Vercel setup

| Setting | Value |
|---|---|
| Project name | `caspeco-agent` |
| Framework Preset | Next.js |
| Node.js Version | 22.x |
| Install Command | `npm ci` |
| Root Directory | not needed (the app is at the repository root) |
| Function Region | the same region as the www project; it must be an EU region |
| Deployment Protection | must leave the production domain reachable without login (the main site fetches from it). Preview protection can stay on |

Never add `www.caspeco.com` to this project; use its default production domain.

## Environment variables

Set these in Vercel (Project Settings > Environment Variables) on the agent project. Mark secrets as Sensitive, use separate values for Preview and Production, and redeploy after every change. `.env.example` is the complete template.

| Variable | Preview | Production | Purpose |
|---|---|---|---|
| `AGENT_LEADS_ENABLED` | `true` | `false` until the pre-go-live checks pass, then `true` | Kill switch for the demo-request action (`false` gives 503) |
| `AGENT_LEADS_WP_ENDPOINT` | WP staging URL, or unset | WP plugin endpoint (`https://`, no redirects) | Where demo requests are forwarded. Unset gives 503 `not_configured` |
| `AGENT_LEADS_HMAC_SECRET` | own secret | own secret | HMAC-SHA256 signing secret, at least 32 characters, same as in the WP plugin |
| `AGENT_RATE_LIMIT_SALT` | random value | random value | Key for hashed rate-limit keys; falls back to the HMAC secret |
| `AGENT_HUBSPOT_ENABLED` | `false` | `false`, `true` only after HubSpot setup | Also submit leads to HubSpot (optional) |
| `AGENT_HUBSPOT_FORM_GUID` | unset | HubSpot form GUID | Needed when HubSpot is enabled |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | optional | set before leads go on | Shared rate limits across instances |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | optional | alternative to the Upstash pair | Vercel KV; `UPSTASH_*` wins if both are set |
| `AGENT_CLIENT_IP_HEADER` | unset | unset unless the IP check shows the default is wrong | The one header trusted for the client IP |
| `AGENT_DIAGNOSTICS_TOKEN` | unset | only during the go-live IP check, then remove and redeploy | At least 32 characters; enables IP diagnostic headers on `GET /mcp` |

The main site (www) needs only one variable: `AGENT_ORIGIN`, set to this project's production domain.

## More

Everything else lives in the full package on the `release/2026-12` branch (snapshot: tag `v1.0.0`):

- Full package: https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12
- Deployment guide: [DEPLOYMENT.md](https://github.com/Development-gomo/Agentic-SME-Caspeco/blob/release/2026-12/DEPLOYMENT.md)
- Main-site patches: [docs/CHANGES-TO-EXISTING-CODE.md](https://github.com/Development-gomo/Agentic-SME-Caspeco/blob/release/2026-12/docs/CHANGES-TO-EXISTING-CODE.md)
- Main-site kit: [caspeco-site/](https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12/caspeco-site)
- WordPress plugin: [caspeco-agent-leads/](https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12/caspeco-agent-leads)
- Smoke test and validator: [tools/](https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/release/2026-12/tools)
- Snapshot: https://github.com/Development-gomo/Agentic-SME-Caspeco/tree/v1.0.0

Dependency pins and notes: [DEPENDENCIES.md](DEPENDENCIES.md).
