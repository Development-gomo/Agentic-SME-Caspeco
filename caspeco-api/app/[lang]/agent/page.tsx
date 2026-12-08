/**
 * Machine-readable agent page: /agent (sv), /en/agent, /no/agent, /fr/agent, /frbg/agent, /nl/agent.
 * Static, server-rendered. None of these components is a client component (no 'use client', no hooks), so
 * the page adds no client JavaScript of its own; the App Router still ships its runtime and inlines the RSC
 * payload (a serialised copy of the rendered tree), which is why the long lists are capped (load.ts).
 * Content comes from agent-data via lib/agent/data (the same source as the /agent/v1 JSON API and
 * the MCP server). Update the data, not this page.
 *
 * Landmark: the page renders inside this app's own `app/[lang]/layout.tsx`, which provides `<html lang>`,
 * `<main>` and the discovery `<link>` tags, so the page itself is an `<article>` (a nested `<main>` is
 * invalid HTML).
 */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AGENT_PAGE_URLS } from '../../../lib/agent/config';
import { BCP47, isLang, LANGS, ui, X_DEFAULT_LANG, type Lang } from '../../../lib/agent/i18n';
import s from './agent.module.css';
import { buildJsonLd, jsonLdString } from './jsonld';
import { loadAgentPageData } from './load';
import { AgentInstructions } from './sections/agent-instructions';
import { Articles } from './sections/articles';
import { CaseStudies } from './sections/case-studies';
import { Contact } from './sections/contact';
import { Faq } from './sections/faq';
import { Industries } from './sections/industries';
import { Integrations } from './sections/integrations';
import { LlmDiscovery } from './sections/llm-discovery';
import { Metadata as MetadataSection } from './sections/metadata';
import { Overview } from './sections/overview';
import { PageIndex } from './sections/page-index';
import { PrimaryContact } from './sections/primary-contact';
import { Products } from './sections/products';
import { QuickAnswer } from './sections/quick-answer';
import { SiteIndex } from './sections/site-index';
import { Solutions } from './sections/solutions';
import { Support } from './sections/support';

export const dynamicParams = false;

type Params = { lang: string };

export function generateStaticParams(): Params[] {
  return LANGS.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const t = ui(lang).labels;
  const languages: Record<string, string> = {};
  for (const l of LANGS) languages[BCP47[l]] = AGENT_PAGE_URLS[l];
  languages['x-default'] = AGENT_PAGE_URLS[X_DEFAULT_LANG];
  return {
    title: t.page_title,
    description: t.page_description,
    alternates: { canonical: AGENT_PAGE_URLS[lang], languages },
    robots: { index: true, follow: true },
  };
}

export default async function AgentPage({ params }: { params: Promise<Params> }) {
  const { lang: raw } = await params;
  if (!isLang(raw)) notFound();
  const lang: Lang = raw;
  const t = ui(lang);
  const data = await loadAgentPageData(lang);
  const jsonLd = buildJsonLd(data);

  return (
    <article className={s.page} lang={BCP47[lang]} id="agent-page" aria-label={t.labels.page_title}>
      <header className={s.header}>
        <p className={s.muted} aria-hidden="true">
          caspeco@agent:~$ cat overview.{lang}
        </p>
        <h1 className={s.h1}>{t.labels.page_title}</h1>
      </header>

      <MetadataSection lang={lang} />
      <LlmDiscovery lang={lang} />
      <AgentInstructions lang={lang} />
      <QuickAnswer lang={lang} company={data.company} />
      <SiteIndex lang={lang} />
      <PrimaryContact lang={lang} company={data.company} />
      <Overview lang={lang} company={data.company} />
      {/* Contact and FAQ before the long lists (review R-06); order = AGENT_PAGE_SECTIONS in lib/agent/i18n.ts. */}
      <Contact lang={lang} company={data.company} />
      <Faq lang={lang} list={data.faq} />
      <Products lang={lang} items={data.products} />
      <Solutions lang={lang} items={data.solutions} products={data.products} />
      <Industries lang={lang} items={data.industries} products={data.products} cases={data.cases.items} />
      <Support lang={lang} items={data.support} />
      <CaseStudies lang={lang} list={data.cases} products={data.products} industries={data.industries} />
      <Integrations
        lang={lang}
        list={data.integrations}
        categories={data.integrationCategories}
        ownPageUrl={data.integrationsPageUrl}
      />
      <Articles lang={lang} list={data.articles} />
      <PageIndex lang={lang} count={data.pageCount} pagesUrl={data.pagesUrl} />
      {/* JSON-LD last: crawlers read it anywhere, and the visible content comes first for truncating fetchers. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
    </article>
  );
}
