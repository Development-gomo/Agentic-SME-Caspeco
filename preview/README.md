# Preview outputs

Rendered output of the Agentic Web package. The text and JSON files were captured on 2026-12-07 from a local Next.js 16.4.6 scaffold;
the six `agent-page-*.html` files were re-captured on 2026-12-08 with `curl` from the standalone app (`caspeco-api/`: `next build` +
`next start -p 3917`). The app's output did not change, so the text and JSON files stay byte-identical. **Nothing here is deployed**:
these are local renders for review, not live caspeco.com content. No secrets are included.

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
| `agent-page-{sv,en,no,fr,frbg,nl}.html` | `/agent`, `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent` (raw HTML from the standalone app: `<html lang>`, the four discovery `<link>` tags, `<main>` and CSS-module class names; JS and CSS are referenced as `/agent-static/_next/...` and are not included here) |

The package-root `ai.txt`, `llms.txt` and `api-catalog.json` are byte-identical to the copies here, and `tools/validate-package.mjs` checks that.

Absolute URLs inside the files use the production origin `https://www.caspeco.com` (from `lib/agent/config.ts`).

Note on the six `agent-page-*.html` files: they are the real output of the standalone app. The `<html lang>` (`sv-SE`, `en`, `nb-NO`, `fr-FR`, `fr-BE`, `nl`), `<link rel="ard">`, `api-catalog`, `service-desc` and llms.txt `alternate` links, `<main>` and the `/agent-static` asset URLs all come from the app itself (`app/[lang]/layout.tsx`, `next.config.mjs`). Under www.caspeco.com the same HTML is served through the proxy rewrites. The files are not byte-compared by the validator; re-capture them with `curl` from the running app after a release (the other files in this folder are checked against the root reference copies).
