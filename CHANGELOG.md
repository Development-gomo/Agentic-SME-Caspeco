# Changelog

## 1.0.0 — 2026-12-08

### Added

- Standalone Next.js 16.4.6 app (Node 22.x): `/agent` pages in 6 languages, `/agent/v1` JSON API, `/mcp` MCP server, and the discovery files (`llms.txt`, `ai.txt`, `api-catalog.json`, `openapi.json`, `/.well-known/*`).
- Configurable client IP header (`AGENT_CLIENT_IP_HEADER`) for the rate limit and the signed client IP.
- Diagnostics token on `GET /mcp` (`AGENT_DIAGNOSTICS_TOKEN`), off by default, for the go-live IP check.

## Repository layout (2026-12-08)

Branch `main` holds only this app, with its files at the repository root. The full package (deployment guide, WordPress plugin, main-site kit, tools, docs) is on branch `release/2026-12` and tag `v1.0.0`.
