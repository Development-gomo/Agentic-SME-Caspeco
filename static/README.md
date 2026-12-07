# Static copy of the ARD manifest

`static/.well-known/ard.json` is a ready-made copy of the Agentic Resource Discovery (ARD) manifest. It is byte-for-byte what the generated route `caspeco-api/app/.well-known/ard.json/route.ts` serves. It was captured from the Next 16 test build on 2026-12-07 (dataset date 2026-12-07) and validated against the official ARD schema (`ArdManifest`, spec v0.91) on 2026-12-04: 7 entries, valid; only `updatedAt` has changed since.

## Use the route OR this file, never both

| Option | When to use it | What to do |
|---|---|---|
| **A. Generated route (recommended)** | You deploy the package's Next.js code | Keep `app/.well-known/ard.json/route.ts`. Ignore this folder. The manifest updates itself whenever the data or config changes. |
| **B. Static file** | You want to fix the ARD check before the rest of the package ships, or host the manifest outside Next.js (CDN, another server) | Copy `static/.well-known/ard.json` to the Next.js app's `public/.well-known/ard.json` and do **not** add the route. |

Do not ship both. When `public/.well-known/ard.json` and `app/.well-known/ard.json/route.ts` exist together, Next.js reports a "conflicting public file and page" error. Even where a build gets through, only one of the two is served, and the stale copy can win.

## Requirements for option B

- **Middleware passthrough.** The site middleware must let `/.well-known/ard.json` through; today it rewrites unknown paths to `/sv` and returns HTML, which is what fails the PageSpeed "ARD manifest is invalid" check. Use patch 1 in `docs/CHANGES-TO-EXISTING-CODE.md`, or at minimum exclude `/.well-known/ard.json` from the middleware matcher.
- **Content type.** The file must be served as `application/json`. Vercel does this for `.json` files in `public/`.
- **Discovery link.** Optionally add `<link rel="ard" href="/.well-known/ard.json">` to the root layout (patch 5).
- **Links still resolve.** The manifest points at the MCP server card, `openapi.json`, the API catalog, `llms.txt`, `llms-full.txt`, the `/agent` page and the developer portal. Until the rest of the package is deployed, those URLs (except the developer portal) return the site's soft-404 page. Agents that follow the links will find nothing until then, so ship option B early only as a stopgap.

## Keep it up to date

The static copy does not change by itself. Regenerate it after any change to `agent-data/`, `DATASET` in `lib/agent/config.ts`, or `lib/agent/ard.ts`:

```powershell
curl.exe -s http://localhost:3000/.well-known/ard.json -o static/.well-known/ard.json
```

Run that against a local `next start` (or `next dev`) build of the package, then run `node tools/validate-package.mjs --base-url http://localhost:3000`. The validator checks that the static copy is well-formed and that its `updatedAt` matches `DATASET.dateModified`. With `--base-url` it also warns if the copy differs from the served manifest.
