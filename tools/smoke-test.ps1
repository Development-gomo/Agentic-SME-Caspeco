# Wrapper: .\smoke-test.ps1 [-BaseUrl http://localhost:3000] [-AllowLeadTest] [-Timeout 20000] [-VerboseOutput]
# Delegates to smoke-test.mjs, so it runs exactly the same checks as smoke-test.sh and the .mjs
# (discovery, JSON API, agent pages, MCP incl. no-store on GET /mcp, demo-request consent gate,
# CORS origin on demo-request, silent honeypot 202; a 429 on the lead/honeypot test is a warning).
# Needs Node 20+. Exit code is the one of smoke-test.mjs (0 ok, 1 failed check, 2 bad usage).
param(
  [string]$BaseUrl = 'http://localhost:3000',
  [switch]$AllowLeadTest,
  [int]$Timeout = 20000,
  [switch]$VerboseOutput
)
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Write-Error 'Node.js 20+ is required (node not found on PATH).'; exit 2 }
$script = Join-Path $PSScriptRoot 'smoke-test.mjs'
$argsList = @($script, '--base-url', $BaseUrl, '--timeout', "$Timeout")
if ($AllowLeadTest) { $argsList += '--allow-lead-test' }
if ($VerboseOutput) { $argsList += '--verbose' }
& node @argsList
exit $LASTEXITCODE
