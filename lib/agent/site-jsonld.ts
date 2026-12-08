/**
 * Site-wide JSON-LD (Organization + WebSite) and the shared helpers the agent page uses
 * (app/[lang]/agent/jsonld.ts).
 *
 * The main site (www.caspeco.com, a separate repo) does NOT import this module: it embeds the same nodes from
 * caspeco-site/site-jsonld.json, which tools/export-site-jsonld.mjs exports from the running agent pages
 * (docs/CHANGES-TO-EXISTING-CODE.md, patch 10). Re-export that file whenever company.json changes.
 *
 * Bundle weight: this module imports ONLY `agent-data/company.json` (about 45 KB) plus config.ts and i18n.ts,
 * which have no data imports. Do not import lib/agent/data here: that would pull every agent-data file
 * (about 1.3 MB) into every page's server bundle.
 *
 * Usage inside THIS app only (`@/` is this app's tsconfig alias for the repository root):
 *
 *   import { buildSiteJsonLd, jsonLdString } from '@/lib/agent/site-jsonld';
 *   // `lang` validated as a site language:
 *   <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(buildSiteJsonLd(lang)) }} />
 */

import companyFile from '../../agent-data/company.json';
import { SITE_NAME, SITE_URL } from './config';
import { BCP47, fallbackChain, isLang, type Lang } from './i18n';
import type { Company, CompanyLocale, ContactChannel } from './types';

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

/** Serialise for an inline <script>: `<` and line separators are escaped so the payload can never close the tag. */
export function jsonLdString(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

const COMPANY: Company | undefined = (companyFile as unknown as { items?: Company[] }).items?.[0];

/** Company locale for `lang`, walking the same fallback chain as the data layer. */
function companyLocale(lang: Lang): CompanyLocale | undefined {
  const locales = COMPANY?.locales as Partial<Record<Lang, CompanyLocale>> | undefined;
  if (!locales) return undefined;
  for (const l of fallbackChain(lang)) if (locales[l]) return locales[l];
  return undefined;
}

/**
 * schema.org `contactType` for a contact-channel purpose. Google documents 'customer service',
 * 'technical support' and 'sales'; other purposes stay free text (for example 'privacy').
 */
export function contactTypeOf(purpose: ContactChannel['purpose']): string {
  switch (purpose) {
    case 'general':
      return 'customer service';
    case 'support':
      return 'technical support';
    case 'sales':
      return 'sales';
    default:
      return String(purpose);
  }
}

/**
 * ContactPoints from the company contact channels (email and phone only).
 * De-duplicated by (contactType, channel, value, areaServed); points that differ only in market are merged
 * into one ContactPoint with an `areaServed` list. A 'global' market means no area restriction.
 */
export function buildContactPoints(channels: readonly ContactChannel[]): Record<string, unknown>[] {
  const groups = new Map<string, { contactType: string; kind: 'email' | 'phone'; value: string; areas: Set<string>; global: boolean }>();
  for (const c of channels) {
    if (c.kind !== 'email' && c.kind !== 'phone') continue;
    const value = c.value.trim();
    const contactType = contactTypeOf(c.purpose);
    const key = `${contactType}|${c.kind}|${c.kind === 'email' ? value.toLowerCase() : value.replace(/[\s-]/g, '')}`;
    const g = groups.get(key) ?? { contactType, kind: c.kind, value, areas: new Set<string>(), global: false };
    if (!c.market || c.market === 'global') g.global = true;
    else g.areas.add(c.market);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => {
    const areas = [...g.areas];
    return {
      '@type': 'ContactPoint',
      contactType: g.contactType,
      ...(g.kind === 'email' ? { email: g.value } : { telephone: g.value }),
      ...(!g.global && areas.length ? { areaServed: areas.length === 1 ? areas[0] : areas } : {}),
    };
  });
}

/** Organization node (`@id` ORGANIZATION_ID). `lang` picks the description language (default sv). */
export function buildOrganizationJsonLd(lang: Lang = 'sv'): Record<string, unknown> {
  const co = COMPANY;
  const loc = companyLocale(lang);
  const sameAs = [...new Set((co?.socials ?? []).map((s) => s.url))];
  const contactPoints = buildContactPoints(co?.contact_channels ?? []);
  return {
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: co?.name ?? SITE_NAME,
    ...(co?.legal_name ? { legalName: co.legal_name } : {}),
    url: co?.url ?? `${SITE_URL}/`,
    ...(co?.logo ? { logo: co.logo } : {}),
    ...(loc?.description ? { description: loc.description } : {}),
    ...(co?.hq?.city
      ? {
          address: {
            '@type': 'PostalAddress',
            ...(co.hq.street ? { streetAddress: co.hq.street } : {}),
            ...(co.hq.postal_code ? { postalCode: co.hq.postal_code } : {}),
            addressLocality: co.hq.city,
            addressCountry: co.hq.country,
          },
        }
      : {}),
    ...(co?.founded ? { foundingDate: String(co.founded.year) } : {}),
    ...(contactPoints.length ? { contactPoint: contactPoints } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

/** WebSite node (`@id` WEBSITE_ID), published by the Organization. */
export function buildWebSiteJsonLd(): Record<string, unknown> {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: `${SITE_URL}/`,
    name: SITE_NAME,
    publisher: { '@id': ORGANIZATION_ID },
    inLanguage: Object.values(BCP47),
  };
}

/**
 * Organization + WebSite graph as one JSON-LD document (the agent page itself uses the two node builders
 * above through app/[lang]/agent/jsonld.ts). Accepts the raw `[lang]` route param; anything that is
 * not a site language falls back to Swedish.
 */
export function buildSiteJsonLd(lang: string = 'sv'): { '@context': string; '@graph': Record<string, unknown>[] } {
  const l: Lang = isLang(lang) ? lang : 'sv';
  return { '@context': 'https://schema.org', '@graph': [buildOrganizationJsonLd(l), buildWebSiteJsonLd()] };
}
