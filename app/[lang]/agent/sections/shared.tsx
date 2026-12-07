import type { ReactNode } from 'react';
import type { Lang } from '../../../../lib/agent/i18n';
import { splitLangPath, ui } from '../../../../lib/agent/i18n';
import { SITE_URL } from '../../../../lib/agent/config';
import s from '../agent.module.css';

/**
 * Link text: caspeco.com URLs show only their path ('/en/contact-us'; the root stays 'www.caspeco.com'),
 * other URLs drop the protocol. The href always stays absolute. Shorter text keeps the HTML and the
 * inlined RSC payload small (each link appears in both).
 */
export function shortUrl(url: string): string {
  const own = /^https:\/\/www\.caspeco\.com(\/[^?#]+)/i.exec(url);
  if (own?.[1] && own[1] !== '/') return own[1];
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

export function Ext({ href, children }: { href: string; children?: ReactNode }) {
  return <a href={href}>{children ?? shortUrl(href)}</a>;
}

/**
 * Sources for the page language: entity `sources` list every language version of a page, but the text on
 * this page comes from the page-language version. caspeco.com URLs in other languages are dropped
 * (external URLs are kept); when no URL matches the page language, all are kept.
 */
export function sourcesFor(lang: Lang, urls?: readonly string[]): string[] {
  const list = Array.from(new Set((urls ?? []).filter(Boolean)));
  const own = list.filter((u) => !u.startsWith(`${SITE_URL}/`) || splitLangPath(new URL(u).pathname).lang === lang);
  return own.length ? own : list;
}

/** "Source: <a>…</a>" line; every factual block ends with one. */
export function Sources({ lang, urls, id }: { lang: Lang; urls?: string[]; id?: string }) {
  const list = sourcesFor(lang, urls);
  if (list.length === 0) return null;
  const t = ui(lang).labels;
  return (
    <p className={s.src} id={id}>
      <span className={s.key}>{list.length > 1 ? t.sources : t.source}:</span>{' '}
      {list.map((u, i) => (
        <span key={u}>
          {i > 0 ? ', ' : ''}
          <Ext href={u} />
        </span>
      ))}
    </p>
  );
}

/** Top-level section wrapper. `id` is the language-neutral section id from AGENT_PAGE_SECTIONS. */
export function Sec({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={s.section} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className={s.h2}>
        <span className={s.prompt} aria-hidden="true">
          $
        </span>{' '}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** "Showing n of total. All (JSON)" line under a capped list; renders nothing when nothing was cut. */
export function More({ lang, shown, total, href }: { lang: Lang; shown: number; total: number; href: string }) {
  if (total <= shown) return null;
  const x = EXTRA[lang];
  return (
    <p className={s.muted}>
      {x.shown.replace('{n}', String(shown)).replace('{total}', String(total))} <Ext href={href}>{x.all_json}</Ext>
    </p>
  );
}

/** "Not available in this language" note. */
export function Empty({ lang, text }: { lang: Lang; text?: string }) {
  return <p className={s.muted}>{text ?? ui(lang).labels.not_translated}</p>;
}

/** Minimal extra strings the shared UI table does not carry. Only used where the page must say something non-technical. */
export const EXTRA: Record<
  Lang,
  {
    no_integrations: string;
    see_list: string;
    see_english: string;
    pricing: string;
    markets: string;
    facts: string;
    people: string;
    socials: string;
    offices: string;
    channels: string;
    guide: string;
    /** '{n}' and '{total}' are replaced. */
    shown: string;
    all_json: string;
    page_index: string;
    company_sources: string;
  }
> = {
  sv: {
    no_integrations: 'Inga integrationssidor är publicerade på svenska i den här datamängden.',
    see_list: 'Integrationssida',
    see_english: 'Engelsk lista (JSON)',
    pricing: 'Prissättning',
    markets: 'Marknader',
    facts: 'Fakta',
    people: 'Ledning',
    socials: 'Sociala kanaler',
    offices: 'Kontor',
    channels: 'Kontaktkanaler',
    guide: 'Läs mer',
    shown: "Visar {n} av {total}.",
    all_json: "Alla (JSON)",
    page_index: "Det fullständiga sidindexet för det här språket ({total} sidor) finns som JSON och i sitemap.",
    company_sources: "se Översikt",
  },
  en: {
    no_integrations: 'No integration pages are published in English in this dataset.',
    see_list: 'Integrations page',
    see_english: 'English list (JSON)',
    pricing: 'Pricing',
    markets: 'Markets',
    facts: 'Facts',
    people: 'Leadership',
    socials: 'Social channels',
    offices: 'Offices',
    channels: 'Contact channels',
    guide: 'Read more',
    shown: "Showing {n} of {total}.",
    all_json: "All (JSON)",
    page_index: "The complete page index for this language ({total} pages) is available as JSON and in the sitemap.",
    company_sources: "see Overview",
  },
  no: {
    no_integrations: 'Ingen integrasjonssider er publisert på norsk i dette datasettet.',
    see_list: 'Integrasjonsside',
    see_english: 'Engelsk liste (JSON)',
    pricing: 'Priser',
    markets: 'Markeder',
    facts: 'Fakta',
    people: 'Ledelse',
    socials: 'Sosiale kanaler',
    offices: 'Kontorer',
    channels: 'Kontaktkanaler',
    guide: 'Les mer',
    shown: "Viser {n} av {total}.",
    all_json: "Alle (JSON)",
    page_index: "Den komplette sideindeksen for dette språket ({total} sider) finnes som JSON og i sitemap.",
    company_sources: "se Oversikt",
  },
  fr: {
    no_integrations: "Aucune page d'intégration n'est publiée en français dans ce jeu de données.",
    see_list: "Page des intégrations",
    see_english: 'Liste en anglais (JSON)',
    pricing: 'Tarifs',
    markets: 'Marchés',
    facts: 'Faits',
    people: 'Direction',
    socials: 'Réseaux sociaux',
    offices: 'Bureaux',
    channels: 'Canaux de contact',
    guide: 'En savoir plus',
    shown: "Affichage de {n} sur {total}.",
    all_json: "Tout (JSON)",
    page_index: "L'index complet des pages de cette langue ({total} pages) est disponible en JSON et dans le sitemap.",
    company_sources: "voir Présentation",
  },
  frbg: {
    no_integrations: "Aucune page d'intégration n'est publiée en français (Belgique) dans ce jeu de données.",
    see_list: "Page des intégrations",
    see_english: 'Liste en anglais (JSON)',
    pricing: 'Tarifs',
    markets: 'Marchés',
    facts: 'Faits',
    people: 'Direction',
    socials: 'Réseaux sociaux',
    offices: 'Bureaux',
    channels: 'Canaux de contact',
    guide: 'En savoir plus',
    shown: "Affichage de {n} sur {total}.",
    all_json: "Tout (JSON)",
    page_index: "L'index complet des pages de cette langue ({total} pages) est disponible en JSON et dans le sitemap.",
    company_sources: "voir Présentation",
  },
  nl: {
    no_integrations: "Er zijn in deze dataset geen integratiepagina's in het Nederlands gepubliceerd.",
    see_list: 'Integratiepagina',
    see_english: 'Engelse lijst (JSON)',
    pricing: 'Prijzen',
    markets: 'Markten',
    facts: 'Feiten',
    people: 'Leiding',
    socials: 'Sociale kanalen',
    offices: 'Kantoren',
    channels: 'Contactkanalen',
    guide: 'Lees meer',
    shown: "{n} van {total} weergegeven.",
    all_json: "Alle (JSON)",
    page_index: "De volledige pagina-index voor deze taal ({total} pagina's) is beschikbaar als JSON en in de sitemap.",
    company_sources: "zie Overzicht",
  },
};
