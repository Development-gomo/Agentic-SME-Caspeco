# Data maintenance

The agent layer answers only from `caspeco-api/agent-data/*.json` (bundled into the agent app at build). Content edited in WordPress does not reach agents automatically: a person updates the data, validates it, reviews the diff and releases a new version of the agent app. This is deliberate, so agent answers change only through review. Full schema and API contract: `research/data-model.md` (not shipped; the rules that matter are repeated here).

## Data files

All files have the shape `{ "meta": { version, generated_at, sources }, "items": [...] }`.

| File | Holds | Id prefix |
|---|---|---|
| `company.json` | Exactly one item, id `caspeco`: summary, quick answers, facts, offices, leadership (only if published on the site), contact channels | none (nested: `fact-`, `office-`, `person-`, `contact-`) |
| `products.json` | Products, AI assistants, hardware | `product-` |
| `solutions.json` | Solutions | `solution-` |
| `industries.json` | Industries | `industry-` |
| `integration-categories.json` | Partner categories | `integration-category-` |
| `integrations.json` | Partner integrations | `integration-` |
| `case-studies.json` | Customer cases, results copied as published | `case-` |
| `articles.json` | Article index (title, summary, url, date) | `article-` |
| `faq.json` | Question and answer per language | `faq-` |
| `support.json` | Help, developer portal, GDPR documents | `support-` |
| `pages.json` | One row per URL (sitemap plus the six `/agent` pages); `group_id` links translations; `excluded: true` hides duplicates, campaign and thank-you pages | `page-` (group ids) |
| `openapi.json` | OpenAPI 3.1 description served at `/openapi.json`; its paths must match the route folders | - |

## Id rules

1. Lower-case ASCII kebab-case, at most 120 characters including the prefix: `^[a-z0-9]+(?:-[a-z0-9]+)*$`.
2. Ids are unique across **all** files and never change once published (if a page slug changes, keep the id and update `locales[*].url`).
3. The same id is the API id, the MCP `id` argument, the agent-page anchor (`id="product-pos"`) and the JSON-LD `@id` fragment.
4. Naming: products and industries use short nouns (`product-pos`, `industry-restaurants`); cases use the customer (`case-stars-and-stripes`); integrations use the partner name (`integration-pinchos`); FAQ ids are `faq-{topic}-` plus 3 to 6 words of the question.
5. Cross-references (`product_ids`, `industry_ids`, `category_ids`, `related.*`, `parent_id`, ...) must point to existing ids. `validate-package` enforces this.
6. Excluded content (`-2`/`-2-2` duplicates, campaigns, thank-you pages) gets no entity; at most a `pages.json` row with `excluded: true`.

## Language rules

- **Only verbatim site text.** Every string in a `locales.<lang>` block is text that exists on caspeco.com in that language, with HTML entities decoded (`&#8217;` becomes `’`), no HTML tags, trimmed. No machine translation, ever.
- A missing locale key means "does not exist in that language". Never copy another language's text into a locale. The API omits untranslated items unless `include_untranslated=true`.
- Locale keys: `sv`, `en`, `no`, `fr`, `frbg`, `nl`. `url` (FAQ: `source_url`) is the canonical page, absolute, no trailing slash, and Swedish URLs have no `/sv` prefix.
- `summary` at most 300 characters, `description` at most 2000. Dates are `YYYY-MM-DD`.
- Every top-level entity has non-empty `sources[]` (URLs on the site); every nested fact, office, person and contact channel has a `source`. No invented or computed numbers; case results are copied exactly as published.
- Leadership names only if already published on the site. Pricing is not published: do not add prices.

## Editing and adding items

Edit the JSON directly (UTF-8, 2-space indent) and run `validate-package` before every commit.

- **Product / solution / industry**: copy a neighbouring item, give it the prefixed id, fill `locales` only for the languages where the page exists, add `sources`. Link `industry_ids` / `product_ids` that exist. Also add its page rows to `pages.json` (the refresh tool does this for new URLs).
- **Case study**: id `case-<customer>`, `customer`, `industry_ids`, `product_ids`, per language `title`, `summary`, `results`, `quote`, `url`. Results are copied verbatim.
- **Article**: usually added by the refresh tool (see below). Per language: `title`, `summary`, `url`, `date`, `date_kind`.
- **FAQ**: `{ id, order, topic, locales: { <lang>: { q, a, source_url } }, sources }`. `topic` must be a known topic (`general`, `pricing`, `integrations`, `support`, `security`, `onboarding`, `hardware`, `payments`, or a product category `pos`, `booking`, `staff`, `analytics`, `ai`, `hardware`, `other`).
- **Integration**: id `integration-<partner>`, `category_ids` (from `integration-categories.json`), `product_ids`, per language `name`, `summary`, `url`.
- **Removing** an item: delete it and any reference to it, or keep the id and drop the locale if only one language page disappeared.
- A new API route, a new query parameter or a changed collection requires updating `openapi.json` and the route folders together (`validate-package` cross-checks paths and query parameters; `lang` uses the `LangOrAll` enum, and `search.json` accepts only the documented `type` values, so `type=page` returns 400).

## Refreshing from the live site

`tools/refresh-agent-data.mjs` is free (plain HTTP, no API key) and conservative.

```bash
node tools/refresh-agent-data.mjs --dry-run            # fetch and report only; writes tools/refresh-report.md
node tools/refresh-agent-data.mjs                      # apply
node tools/refresh-agent-data.mjs --changed-only       # only new pages or pages whose sitemap lastmod changed
node tools/refresh-agent-data.mjs --update-titles      # also overwrite changed titles in pages.json
# other flags: --limit N (trial, disables removal detection), --data-dir DIR, --report FILE, --base-url URL, --verbose
```

It fetches `sitemap.xml` and every page (about 2 requests per second), then:

- updates `pages.json`: adds new URLs, refreshes `lastmod`, marks vanished URLs `removed: true`;
- adds **new** articles to `articles.json` and **new** FAQ questions to `faq.json`; existing curated entries are never edited, changed FAQ answers are only reported;
- never touches products, solutions, industries, integrations, case studies, company or support;
- bumps `meta.generated_at` only in files it changed.

### Review `tools/refresh-report.md`

Go through each section before committing: new and removed pages, changed titles, new FAQ, **changed FAQ answers** (decide and edit by hand), fetch failures (rerun), and "needs human curation" (new products, cases, integrations: create the entities manually). Check the diff of every changed JSON file; new article entries may need a better `summary`. The report is a working file; do not ship it to production.

## Release routine

A data refresh is a release of the agent app (its own Vercel project, `caspeco-agent`; see [../DEPLOYMENT.md](../DEPLOYMENT.md) sections 8 and 10). Each release gets a version, a changelog entry, a branch and a tag. The main site needs no deploy, except for a new `site-jsonld.json` (step 7).

1. `git switch main && git pull && git switch -c release/YYYY-MM`.
2. Edit the data by hand (see above) or refresh it with `tools/refresh-agent-data.mjs`; review the diff and `tools/refresh-report.md`.
3. `node tools/validate-package.mjs` (add `--strict` to treat warnings as errors; `--check-live` HEAD-checks external URLs; `--base-url <running app>` also checks the served `llms.txt`/`llms-full.txt`/`ai.txt`). Fix every error. Besides the data checks, the validator cross-checks `openapi.json` against the route handlers (every documented query parameter must be read by its handler), warns when two different ids share an identical description and checks the standalone app files. The expected result is 0 errors and 0 warnings.
4. Bump `DATASET.dateModified` (and `DATASET.version` if the data shape changed) in `caspeco-api/lib/agent/config.ts`. `DATASET` is the single source of the dataset date and version (there is no `agent-data/meta.json`); it feeds the ARD manifest, the API catalog, `ai.txt`, the API `meta`, the agent page (visible "Last updated") and the JSON-LD `dateModified`; the `llms` files do not read it. If you edit a data file by hand, also update that file's own `meta.generated_at`. The root reference copies (`ai.txt`, `llms.txt`, `api-catalog.json`) and the `preview/` files carry the date and are re-captured from the running app in this step: the validator checks that they match.
5. Test: in `caspeco-api/` run `npm ci && npm test && npm run build`, then `npm start` and, from the repository root, `node tools/smoke-test.mjs --mode agent --base-url http://localhost:3000`. Run `npm audit --omit=dev` too.
6. Bump the version: `cd caspeco-api && npm version <minor|patch> --no-git-tag-version` (updates `package.json` and `package-lock.json`). Minor for a monthly data or feature release, patch for fixes only, major for a breaking API change. Add the entry to `CHANGELOG.md` (repository root).
7. If `caspeco-api/agent-data/company.json` changed: with the app running, `node tools/export-site-jsonld.mjs --base-url http://localhost:3000` rewrites `caspeco-site/site-jsonld.json`; commit it with the release (before step 8) and tell Caspeco's developers to update `lib/site-jsonld.json` on the main site (patch 10). `validate-package --strict --base-url ...` fails while the file and the agent pages differ.
8. Commit, push the branch, open a pull request to `main`, merge after review. Tag the merged commit and push the tag: `git tag -a vX.Y.Z -m "caspeco-agent vX.Y.Z (YYYY-MM)" <commit>` and `git push origin release/YYYY-MM vX.Y.Z`.
9. Deploy the agent project (merging to its production branch deploys it). When the deployment is ready: `node tools/smoke-test.mjs --mode agent --base-url <AGENT_ORIGIN>`.
10. **Purge the main project's (www) CDN cache**, so no cached response of an agent path survives. Then `node tools/smoke-test.mjs --mode site --base-url https://www.caspeco.com --agent-origin <AGENT_ORIGIN>` and `node tools/validate-package.mjs --strict --base-url https://www.caspeco.com`.

There is no runtime cache to clear on the agent project: the JSON is bundled into the functions and the CDN header is `s-maxage=3600`; the purge in step 10 covers the www side. To roll back, use Instant Rollback on the agent project (DEPLOYMENT.md section 11).

## Cadence and ownership

- **Monthly** refresh and review, plus **on every launch** that changes products, pricing text, cases, integrations, offices or contact details, and after language launches (add the new locale blocks).
- **Owner**: assign one named person at Caspeco (marketing/web) as data owner and one developer as deployer; GO MO can run the refresh under a maintenance agreement. Record the owner here when agreed: _to be filled by Caspeco_.
- The agent pages show only capped lists (articles 20, integrations 20, case studies 10, FAQ 25; `AGENT_PAGE_CAPS` in `caspeco-api/app/[lang]/agent/load.ts`); the full lists stay in the JSON API and `llms-full.txt`. Adding items to the data does not grow the page beyond the caps.
- Contact details (emails, phone) in `company.json` are what `ai.txt`, `llms.txt` and the agent pages print (and what `lib/agent/site-jsonld.ts` turns into the de-duplicated ContactPoints, which the main site embeds through `caspeco-site/site-jsonld.json`); update them first when they change, then follow steps 7 to 10 of the release routine.
