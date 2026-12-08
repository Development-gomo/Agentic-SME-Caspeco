# Agent page (`app/[lang]/agent/`)

Machine-readable summary of caspeco.com for AI agents, one page per language:

| Language | Public URL |
|---|---|
| sv | `/agent` (the app's `next.config.mjs` rewrites it to `/sv/agent`; `/sv/agent` itself 301s to `/agent`) |
| en, no, fr, frbg, nl | `/en/agent`, `/no/agent`, `/fr/agent`, `/frbg/agent`, `/nl/agent` |

The page is rendered by the standalone app in `caspeco-api/` (its own Vercel project, proxied under www.caspeco.com), inside the
app's own `app/[lang]/layout.tsx`. That layout rejects an unknown `lang` with `notFound()` and renders `<html lang>` (BCP 47 from
`lib/agent/i18n.ts`: `sv-SE`, `en`, `nb-NO`, `fr-FR`, `fr-BE`, `nl`), the four discovery `<link>` tags (`rel="ard"`,
`api-catalog`, `service-desc`, an llms.txt `alternate`; URLs from `config.ts`) and `<body><main>`. Its JS and CSS load from
`/agent-static` (`assetPrefix` in `next.config.mjs`). The HTTP `Link` header for the six pages is set in `next.config.mjs`.
The page uses the async `params` signature (`params: Promise<{ lang: string }>`).

## How it renders

- `page.tsx` is an async server component and renders an `<article id="agent-page" aria-label=...>` (the `[lang]` layout provides
  `<main>`, so the article is not a second `<main>`). None of its components is a client component (no `'use client'`, no hooks), so it adds no client
  JavaScript of its own. The App Router still ships its runtime and inlines the RSC payload, a serialised copy of the rendered
  tree, so every item on the page costs roughly three times its HTML size. That is why the long lists are capped (below).
- `generateStaticParams` lists the six languages, `dynamicParams = false`, and an unknown `lang` calls `notFound()`.
- `generateMetadata` sets title and description per language, canonical (public URL, no `/sv` prefix), `alternates.languages`
  (BCP 47 codes plus `x-default` = Swedish) and `robots: index, follow`.
- `load.ts` is the only file that reads data (`lib/agent/data`), always in the page language. Content that does not exist in a
  language is omitted, never copied from another language. For fr/frbg/nl the integrations section says so and links to the
  English list.
- Caps (`AGENT_PAGE_CAPS` in `load.ts`): articles 20, integrations 20 (one per category first), case studies 10, FAQ 25 (one
  per topic first). A capped section ends with "Showing n of total" and a link to the JSON endpoint with the full list. The page
  index is only a pointer to `/agent/v1/pages.json` and the sitemap. Products and industries show the summary (product features
  as names only); full descriptions are in the JSON endpoints and `llms-full.txt`. Source lines list the page-language URLs only.
- `sections/*.tsx` has one component per section, in the order of `AGENT_PAGE_SECTIONS`:
  metadata, llm-discovery, agent-instructions, quick-answer, site-index, primary-contact, overview, contact, faq, products,
  solutions, industries, support, case-studies, integrations, articles, page-index. Contact and FAQ come before the long lists
  so fetchers that truncate long pages still see them. Sections look themselves up with `agentSection(key)`, never by index.
- Ids are the entity ids from `research/data-model.md` (`product-pos`, `case-...`, `integration-...`, `industry-...`,
  `article-...`, `faq-...`, `office-...`, `person-...`), identical on all six pages. The same ids are the JSON-LD `@id` fragments.
- The `agent-instructions` block is always English: cite sources, prefer the API or MCP, demo requests need explicit user
  consent and go through `POST /agent/v1/demo-request.json` or MCP `submit_demo_request`, never submit the human HubSpot form,
  product APIs live on developers.caspeco.se and need authentication.
- FAQ answers are plain HTML inside `<details>`, so they are visible to crawlers without JavaScript.
- `jsonld.ts` builds the `@graph` (Organization, WebSite, WebPage with `hasPart`, ItemList of SoftwareApplication, ItemList of
  the shown case studies, FAQPage of the shown questions). Organization and WebSite come from `lib/agent/site-jsonld.ts`; the
  main site embeds the same nodes from `caspeco-site/site-jsonld.json`, exported from these pages (patch 10). The script is rendered at the end of the article, after the visible content, through
  `jsonLdString()` (JSON with `<`, U+2028 and U+2029 written as Unicode escapes).
- `agent.module.css` is a scoped CSS module (dark monospace "machine output" look, responsive, honours
  `prefers-reduced-motion`). No global CSS.

## Maintenance

1. Change content in `agent-data/*.json`, not in these files. The page, the JSON API and the MCP server all read the same data.
2. After any data change bump `DATASET.dateModified` in `lib/agent/config.ts` (it feeds the visible "Last updated", the JSON-LD
   `dateModified` and the API `meta`). Bump `DATASET.version` when the data shape changes.
3. New page on the live site: add it to `agent-data/pages.json` (it then appears in `/agent/v1/pages.json`). New article or case study:
   add the entity with a `source` URL, with a locale per language it exists in.
4. Do not add entries to the `llm-discovery` section; keep it as is. Change URLs only in `lib/agent/config.ts`.
5. Never hardcode URLs here. Use `config.ts` helpers. Never add client components to this route.
6. Excluded pages (`-2-2` duplicates, campaigns, thank-you) stay out of the index (`excluded: true` in `pages.json`).
