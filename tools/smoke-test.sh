#!/usr/bin/env sh
# Wrapper: ./smoke-test.sh [--base-url http://localhost:3000] [--mode agent|site] [--agent-origin URL] [--allow-lead-test] [--timeout 20000] [--verbose]
# Delegates to smoke-test.mjs (all arguments are passed through), so it runs exactly the same checks as
# smoke-test.ps1 and the .mjs (discovery, JSON API, agent pages incl. <html lang>, rel="ard", /sv/agent 301 and
# /agent-static assets, host-leak checks, MCP incl. no-store on GET /mcp,
# demo-request consent gate, CORS origin on demo-request, silent honeypot 202; a 429 on the
# lead/honeypot test is a warning).
# Needs Node 20+. Exit code is the one of smoke-test.mjs (0 ok, 1 failed check, 2 bad usage).
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20+ is required (node not found on PATH)." >&2
  exit 2
fi
DIR="$(cd "$(dirname "$0")" && pwd)"
exec node "$DIR/smoke-test.mjs" "$@"
