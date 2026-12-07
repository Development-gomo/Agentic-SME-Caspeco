# Preview outputs

Rendered output of the Agentic Web package, captured on 2026-12-07 from a local Next.js 16.4.6 scaffold
(`next build` + `next start -p 3916`) that mimics Caspeco's routing (`[lang]` layout that wraps pages in `<main>`,
`[slug]`, `[...rest]`, proxy that rewrites non-prefixed paths to `/sv/...` except agent paths). **Nothing here is deployed**: these are
local renders for review, not live caspeco.com content. No secrets are included.

| File | Source URL (path) |
|---|---|
| `llms.txt`, `llms-full.txt`, `ai.txt` | `/llms.txt`, `/llms-full.txt`, `/ai.txt` |
| `openapi.json` | `/openapi.json` (OpenAPI 3.1) |
| `api-catalog.json` | `/api-catalog.json` (APIs.json) |
| `well-known-api-catalog.json` | `/.well-known/api-catalog` (RFC 9727 linkset) |
| `well-known-ard.json` | `/.well-known/ard.json` |
| `mcp-server-card.json` | `/.well-known/mcp/server-card.json` |
| `mcp-tools-list.json` | JSON-RPC `tools/list` on `/mcp` (14 tools) |
| `agent-v1-*.json` | `/agent/v1/index.json`, `company.json?lang=en`, `products.json?lang=sv`, `products/product-pos.json?lang=all`, `integrations.json?lang=no`, `case-studies.json?lang=fr`, `faq.json?lang=nl`, `search.json?q=bokning` |
| `agent-page-{sv,en,no,fr,frbg,nl}.html` | `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent` (raw HTML, CSS-module class names, no site chrome beyond the scaffold's header/footer) |

The package-root `ai.txt`, `llms.txt` and `api-catalog.json` are byte-identical to the copies here, and `tools/validate-package.mjs` checks that.

Absolute URLs inside the files use the production origin `https://www.caspeco.com` (from `lib/agent/config.ts`).

Note on the six `agent-page-*.html` files: they were rendered in a bare test scaffold, so `<html lang="sv">` and the missing `<link rel="ard">` / discovery links reflect that scaffold, not the package. On the real site Caspeco's root layout supplies them through patches 5 and 9. Only `<article lang=...>` comes from the package.
