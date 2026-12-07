# Audit findings: www.caspeco.com, 2026-12-02

What we measured on the live site before the agentic web package, the evidence for every issue, and the state we expect after the package and [CHANGES-TO-EXISTING-CODE.md](CHANGES-TO-EXISTING-CODE.md) are deployed.

## Sources

| Source | What | Where (not shipped) |
|---|---|---|
| PageSpeed Insights | Lighthouse lab scores + Agentic Browsing category, mobile and desktop, home page, 2026-12-02 12:23 | `agenticweb/pagespeed-2026-12-02/` (screenshots + report link) |
| ChatGPT | "Is caspeco.com LLM/AI/Agent friendly?" shared conversation, 2026-12-02 12:21 | `agenticweb/chatgpt-share-2026-12-02/` |
| Site harvest | All 653 sitemap URLs + 15 developer-portal pages: status, title, meta, h1, lang, canonical, hreflang, JSON-LD, FAQ, RSC payloads, links | `agenticweb/research/` (`harvest-summary.md`, `inventory.csv`, `translation-groups.json`, `jsonld.json`) |
| curl checks | Status codes, headers and HTML of key URLs, run 2026-12-02 | excerpts below |

Stack (from headers): Vercel (`Server: Vercel`), Next.js App Router (`X-Powered-By: Next.js`), routes `/[lang]`, `/[lang]/[slug]`, `/[lang]/[slug]/[...rest]`, headless WordPress (`/assets/uploads/...`). Swedish is served at the root and internally rewritten to `/sv` (`X-Nextjs-Rewritten-Path: /sv`).

## Baseline scores

| Category (Lighthouse) | Mobile | Desktop |
|---|---|---|
| Performance | 82 | 94 |
| Accessibility | 94 | 94 |
| Best Practices | 96 | 96 |
| SEO | 92 | 92 |
| **Agentic Browsing** | **3/4** | **3/4** |

Field data (CrUX, mobile, 28 days): Core Web Vitals passed, LCP 1.7 s, CLS 0, FCP 1.7 s.

### Agentic Browsing audits

| Audit id | Title | Result |
|---|---|---|
| `ard-schema` | ARD manifest is invalid | **FAIL** ("Malformed JSON in manifest: Unexpected token '<'") |
| `agent-accessibility-tree` | Accessibility tree is well-formed | pass |
| `cumulative-layout-shift` | Cumulative Layout Shift | pass |
| `llms-txt` | llms.txt follows recommendations | pass |
| `webmcp-form-coverage` | WebMCP form coverage | not applicable (unscored) |
| `webmcp-registered-tools` | WebMCP tools registered | not applicable (unscored) |
| `webmcp-schema-validity` | WebMCP schemas are valid | not applicable (unscored) |

### ChatGPT assessment (2026-12-02)

Verdict: readable for public content, "with gaps in FAQ extraction and unverified crawler access".

| Area | ChatGPT finding |
|---|---|
| Content | Home and Booking pages readable; links to Kassa, Personal, Bokning, Analys |
| FAQ | Text extraction returned FAQ **questions without answers** on the Swedish Booking page and the English Help Center (example: "Kan Bokning kopplas ihop med Caspeco Kassa?") |
| Discovery | Could not verify robots.txt, sitemap, llms.txt, `/.well-known/api-catalog`, JSON-LD, canonicals or hreflang |
| Actions | "Boka en demo" links to the contact page; developer portal documents authenticated APIs; no agent-usable demo workflow verified |
| Its priorities | 1) verify crawler access and sitemap, 2) FAQ answers in the initial HTML, 3) link the developer portal from Integrations |

---

## Findings

Severity: **Blocker** = stops agent access; **High** = agents get wrong or incomplete data; **Medium** = quality/SEO; **Low** = hygiene. "Patch" refers to CHANGES-TO-EXISTING-CODE.md.

### F1. Every unknown path is rewritten to `/sv/…` and answers 200 HTML (Blocker, patch 1)

```text
/.well-known/ard.json        200 text/html; charset=utf-8
/.well-known/api-catalog     200 text/html; charset=utf-8
/llms-full.txt               200 text/html; charset=utf-8
/ai.txt                      200 text/html; charset=utf-8
/openapi.json                200 text/html; charset=utf-8
/api-catalog.json            200 text/html; charset=utf-8
/mcp                         200 text/html; charset=utf-8
/agent/v1/index.json         200 text/html; charset=utf-8
/does-not-exist.json         200 text/html; charset=utf-8
/.env                        200 text/html; charset=utf-8
/wp-login.php                200 text/html; charset=utf-8
/.well-known/security.txt    200 text/html; charset=utf-8
/api/foo                     404 text/plain; charset=utf-8     <- /api/* bypasses the rewrite
/llms.txt                    200 text/plain; charset=utf-8     <- static file, bypasses the rewrite
```

```text
$ curl -sI https://www.caspeco.com/.well-known/ard.json
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
X-Matched-Path: /[lang]/[slug]/[...rest]
X-Nextjs-Rewritten-Path: /sv/.well-known/ard.json
```

```text
$ curl -s https://www.caspeco.com/.well-known/ard.json | head -c 80
<!DOCTYPE html><html lang="sv" class="tenon_f4b69e8-module__Ii5jCW__variable"><head>
```

This is the cause of the failing `ard-schema` audit, and it would hide every agent route of the package.

### F2. Soft 404s: `notFound()` is thrown after the 200 shell is streamed (High, patch 3)

```text
$ curl -sI https://www.caspeco.com/this-page-does-not-exist-xyz
HTTP/1.1 200 OK
X-Matched-Path: /[lang]/[slug]
X-Nextjs-Rewritten-Path: /sv/this-page-does-not-exist-xyz

$ curl -s https://www.caspeco.com/this-page-does-not-exist-xyz | grep -oE '<title>[^<]*</title>|<meta name="robots"[^>]*>'
<title>Caspeco</title>
<meta name="robots" content="noindex"/>

$ curl -s https://www.caspeco.com/this-page-does-not-exist-xyz | grep -o '\$RX("B:1","NEXT_HTTP_ERROR_FALLBACK;404")'
$RX("B:1","NEXT_HTTP_ERROR_FALLBACK;404")
```

The not-found error is raised inside Suspense boundary `B:1` (from a `loading.tsx` or a `<Suspense>` above the page), so the status stays 200. Same result with Googlebot, GPTBot and Bingbot user agents and with `RSC: 1`. Also affected: `/en/this-page-does-not-exist-xyz`, `/artiklar/does-not-exist-xyz`, and the 8 broken switcher targets (F11).

### F3. Static `public/llms.txt` conflicts with the package route (Blocker for the build, patch 2)

```text
$ curl -sI https://www.caspeco.com/llms.txt
Content-Type: text/plain; charset=utf-8
Etag: "ca6ca67a88fc01f569a88991c0be46de"
X-Matched-Path: /llms.txt
X-Vercel-Cache: HIT
$ curl -s https://www.caspeco.com/llms.txt | wc -l
67
```

The file passes Lighthouse's `llms-txt` audit but links English pages only ("the links below are the English pages"). The package replaces it with `app/llms.txt/route.ts` (six languages, generated from the same data as the API); Next.js will not build with both.

### F4. No discovery links in `<head>` (High, patch 5)

```text
$ curl -s https://www.caspeco.com/ | grep -oE '<link rel="(canonical|alternate|ard|api-catalog|service-desc)"[^>]*>'
<link rel="canonical" href="https://www.caspeco.com"/>

$ curl -sI https://www.caspeco.com/ | grep -i '^link: <https'
Link: <https://www.caspeco.com/sitemap.xml>; rel="sitemap", <https://www.caspeco.com/robots.txt>; rel="robots"
```

No `rel="ard"`, `rel="api-catalog"`, `rel="service-desc"` or llms.txt alternate.

### F5. robots.txt: training signal only in the `*` group (High, patch 6)

Live file: named groups for Anthropic (5 user agents), OpenAI (3), Google (2), Perplexity (2), Microsoft (1), Apple (2) and Others (8), each `Allow: /`. Only the last group has the signal:

```text
# All other crawlers
User-agent: *
Content-Signal: ai-train=no, search=yes, ai-input=yes
Allow: /
Disallow: /api/
```

A crawler follows the most specific matching group, so GPTBot, CCBot, Google-Extended, Applebot-Extended and the other named crawlers see no `ai-train=no`. No pointers to llms.txt, ai.txt, the API catalog or the agent page. The file cannot come from `app/robots.ts` (it has comments and a custom directive, and Vercel serves it with `Content-Disposition: inline; filename="robots.txt"`).

### F6. FAQ answers missing from the HTML; entities in JSON-LD (High, patch 7)

- 130 pages with FAQPage JSON-LD, 1,044 questions. JSON-LD is the only structured data type on the site.
- Home page: 6 questions; each question is in the visible HTML, **0 of 6 answers** are (answers exist in the JSON-LD and the RSC payload only).
- Booking product page `/produkt/bokningssystem-for-restaurang-hotell-och-barer`: "Kan Bokning kopplas ihop med Caspeco Kassa?" is visible, its answer ("Ja. Bokning kopplas till Caspeco Kassa, så att bokningsuppgifter, menyval och betalningar följer med till notan …") is not. This is the exact example ChatGPT reported.
- 31 pages have HTML entities inside JSON-LD (61 occurrences, 28 x `&#8217;`), for example on `/en`: "Running a neighbourhood café isn&#8217;t the same as managing a restaura…".

### F7. No hreflang anywhere (High, patch 8)

- Pages with `<link rel="alternate" hreflang>`: **0 of 653**. Sitemap `xhtml:link` entries: **0** (653 `<url>` entries).
- URLs per language: sv 196, en 150, no 142, fr 56, frbg 54, nl 55.
- Translation groups: 270 (single-language 132, two 27, three 56, four 6, five 4, all six 45).
- The translation map is already in each page's RSC payload, e.g. `/about-us`: `"altLangUrls":{"en":"/en/about-us","no":"/no/about-us","fr":"/fr/story","nl":"/nl/story","frbg":"/frbg/a-propos-de-nous"}`. Pages also carry a generic `altLangUrls` that points to each language's home page (switcher fallback), which must not be used for hreflang.

### F8. Invalid `<html lang>` (Medium, patch 9)

```text
/      <html lang="sv"
/en    <html lang="en"
/no    <html lang="no"
/fr    <html lang="fr"
/frbg  <html lang="frbg"    <- not a valid BCP 47 tag (54 pages)
/nl    <html lang="nl"
```

### F9. No Organization / WebSite / Article structured data (Medium, patch 10)

- JSON-LD types seen across 653 pages: FAQPage, Question, Answer only.
- Article pages (179): `og:type=article` but no Article JSON-LD, no `datePublished`; only 15 articles show any date.
- `og:type=article` is set on **all 653 pages**, not only articles.

### F10. Developer portal not linked from Integrations (Medium, patch 12)

`https://developers.caspeco.se` (docs.caspeco.com 308-redirects there) documents the Booking, Analytics and Payment APIs. Links to it from the six Integrations pages: `/integrationer` 0, `/en/integrations` 0, `/no/integrationer` 0, `/fr/integrations` 0 (frbg and nl likewise). The portal is linked from 7 pages site-wide.

### F11. Broken internal link, broken switcher alternates, duplicate slugs (Medium, patch 13)

- Swedish home page button "Se alla integrationer" links `/integrations` → `301 https://www.caspeco.com/integrationer`.
- 8 translation groups whose language switcher points at a non-existent URL; 7 return a soft 404 (200 + noindex), 1 a 301:

| Switcher target | Status |
|---|---|
| `/fr/assistant-daccueil` | 200 noindex, title "Caspeco" |
| `/dokument` | 301 → `/gdpr` |
| `/case/blackstone-2__trashed` | 200 noindex |
| `/no/artikler/caspeco-vs-yabie` | 200 noindex |
| `/no/artikler/caspeco-vs-munu` | 200 noindex |
| `/no/artikler/forenkle-personaladministrasjonen-restaurant-hotell-kafe` | 200 noindex |
| `/en/articles/modernt-kassasystem-for-restaurang` | 200 noindex |
| `/artiklar/filmstaden-qr-bestallningar1-2` | 200 noindex |

- 9 `-2` / `-2-2` slugs in the sitemap, all `index, follow` with self-canonicals. In three cases the clean slug 301-redirects **to** the suffixed URL (`/en/mobile-pos` → `/en/mobile-pos-2-2`, `/no/pay-at-table-mobilt-kassesystem` → `…-2-2`, `/artiklar/artificiell-intelligens-…-efterfragan` → `…-2`); in three the clean slug is a soft 404 (`/nl/artikelen/caspeco-vs-lightspeed`, `/en/partner-category/inversion`, `/no/partner-category/pos-til-analyse`); in three the clean slug is a live duplicate (`/partner/deliverect-leverans`, `/no/partner/deliverect-leveranse`, `/nl/case/noema`). `/en/mobile-pos-2-2` has a Swedish title ("Mobilt kassasystem - Pay at table").

### F12. SEO hygiene (Medium/Low, patch 14)

| Issue | Count | Detail |
|---|---|---|
| More than one `<h1>` | 81 pages, all articles | up to 7; sv 27, en 11, no 12, fr 10, frbg 11, nl 10. Example `/artiklar/hur-valjer-man-kassasystem`: 6 |
| No meta description | 62 on www (71 incl. 9 developer-portal pages) | 44 partner-category pages + `/nl`, `/kontakt`, `/nyheter`, `/kundcase`, `/en/about-us`, … |
| Identical titles | 107 titles shared by 2+ URLs | often cross-language copies |
| Under 100 words | 62 pages | |
| `og:type=article` on non-articles | 474 | every page is `article` |
| Missing canonical | 0 on www | (15 on the developer portal) |

### F13. Bot protection: currently open (preventive, patch 4)

```text
[GPTBot/1.3 ...]            200   (no x-vercel-mitigated header)
[ClaudeBot/1.0 ...]         200
[curl/8.0]                  200
[python-requests/2.32]      200
[empty user agent]          200
```

No challenge today. Turning on Bot Protection "Challenge", the AI Bots ruleset or Attack Challenge Mode later would block non-browser agents; the new POST endpoint needs an edge rate limit.

### F14. What works already

- HTTPS with HSTS (`max-age=63072000`), trailing slashes 308 to the no-slash URL, `/sv/*` 301 to the root.
- Self-referencing canonicals on all 653 pages.
- Sitemap with 653 URLs and `lastmod`, referenced from robots.txt and the `Link` header.
- AI crawler allowlist in robots.txt; `/api/` correctly 404s and is disallowed.
- Clean, readable server-rendered HTML; CLS 0; accessibility tree well formed.
- Public contacts: info@caspeco.se, 018-10 00 18 / +46 18 10 00 18; HubSpot demo form (portal 144556501, eu1).

---

## Expected after-state

| Check | Before (2026-12-02) | After package + patches |
|---|---|---|
| PSI Agentic Browsing | 3/4 (`ard-schema` fails) | **4/4** (valid `/.well-known/ard.json` + `<link rel="ard">`) |
| PSI SEO / Accessibility | 92 / 94 | same or higher (valid hreflang and `html lang`; scores vary between runs, no number promised) |
| `/.well-known/ard.json` | 200 HTML | 200 `application/json`, 7 ARD entries |
| `/llms.txt` | static, English links only | generated, six languages; `/llms-full.txt` added |
| `/ai.txt`, `/openapi.json`, `/api-catalog.json`, `/.well-known/api-catalog` | 200 HTML | 200 text/plain, OpenAPI 3.1, APIs.json 0.16, RFC 9727 linkset |
| `/agent`, `/en/agent`, … (6) | soft 404 | machine-readable agent page per language, in the sitemap with hreflang |
| `/agent/v1/*.json` | soft 404 | 17 JSON endpoints, OpenAPI-described, CORS, CDN-cached |
| `/mcp` | soft 404 | MCP server `caspeco`, 14 tools, stateless Streamable HTTP |
| Demo request by an agent | not possible | `POST /agent/v1/demo-request.json` / MCP `submit_demo_request`, consent-gated (3 layers), HMAC-signed to WordPress `wp_mail` (+ optional HubSpot) |
| Unknown URLs | 200 + noindex | 404 |
| hreflang | 0 pages, 0 sitemap alternates | every translated page + sitemap `xhtml:link`, x-default = sv |
| `<html lang>` | `frbg`, `no` | `fr-BE`, `nb-NO` (and `sv-SE`, `fr-FR`) |
| FAQ answers in HTML | 0 of 6 on home | all answers in server HTML; JSON-LD without entities |
| Structured data | FAQPage only | + Organization, WebSite (all pages), Article with dates, agent-page `@graph` |
| robots.txt training policy | signal in the `*` group only; training crawlers explicitly allowed | `Disallow: /` for GPTBot, ClaudeBot, anthropic-ai, Claude-Web, CCBot, Google-Extended, Applebot-Extended and Meta-ExternalAgent; `Content-Signal` and `Disallow: /api/` in every group; discovery comments (patch 6) |
| Developer portal from Integrations | 0 of 6 | 6 of 6 |
| ChatGPT re-test | questions without answers; discovery unverified | Q+A extracted together; robots, sitemap, llms.txt, api-catalog verifiable |

Re-measure after deploy: PageSpeed (mobile + desktop, same URL), the curl checks in CHANGES-TO-EXISTING-CODE.md, `tools/smoke-test.sh --base-url https://www.caspeco.com`, and the same ChatGPT prompt.
