/**
 * Middleware passthrough for the agent layer.
 *
 * WHY: the site's middleware rewrites every unknown path to `/sv/...` and answers 200 HTML (soft 404).
 * That would swallow `/llms.txt`, `/ai.txt`, `/openapi.json`, `/api-catalog.json`, the agent files under
 * `/.well-known/` (ard.json, api-catalog, mcp/server-card.json), `/mcp` and `/agent/v1` (+ `/agent/v1/*`).
 * Let those paths through untouched, BEFORE any locale logic. The path lists live in lib/agent/config.ts
 * (AGENT_PASSTHROUGH_EXACT / AGENT_PASSTHROUGH_PREFIXES); this file only adds trailing-slash tolerance.
 *
 * Agent PAGES (`/agent`, `/en/agent`, ...) are normal localized pages: do NOT pass them through,
 * the existing locale routing (Swedish `/agent` -> internal `/sv/agent`) must keep handling them.
 *
 * Next 15 — `middleware.ts` at the project root (or `src/`):
 *
 *   import { NextResponse, type NextRequest } from 'next/server';
 *   import { isAgentPath } from './lib/agent/passthrough';
 *
 *   export function middleware(request: NextRequest) {
 *     if (isAgentPath(request.nextUrl.pathname)) return NextResponse.next();
 *     // ...existing locale rewrite logic, unchanged...
 *   }
 *
 * Next 16 — the file is `proxy.ts` and the export is `proxy` (same body):
 *
 *   export function proxy(request: NextRequest) {
 *     if (isAgentPath(request.nextUrl.pathname)) return NextResponse.next();
 *     // ...existing logic...
 *   }
 *
 * If the middleware has a `config.matcher`, either keep it broad (the check above does the work)
 * or add a negative lookahead for these paths, e.g.
 *   '/((?!_next|agent/v1(?:/|$)|mcp(?:/|$)|\\.well-known/(?:ard\\.json|api-catalog|mcp/)|llms\\.txt|llms-full\\.txt|ai\\.txt|openapi\\.json|api-catalog\\.json).*)'
 * Remove `public/llms.txt` — the generated route `app/llms.txt/route.ts` replaces it.
 */

import { AGENT_PASSTHROUGH_EXACT, AGENT_PASSTHROUGH_PREFIXES, isAgentPath as isAgentPathConfig } from './config';

export { AGENT_PASSTHROUGH_EXACT, AGENT_PASSTHROUGH_PREFIXES };

/**
 * True for paths the site middleware/proxy must not rewrite: the discovery files, the agent paths under
 * `/.well-known/`, `/mcp`, `/mcp/*`, `/agent/v1` and `/agent/v1/*`. A trailing slash is ignored
 * (the site 308-redirects it anyway), so `/agent/v1/` is checked as `/agent/v1`.
 */
export function isAgentPath(pathname: string): boolean {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return isAgentPathConfig(p) || isAgentPathConfig(pathname);
}
