import { CONTACT_PAGE_URLS } from '../../../../lib/agent/config';
import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { CompanyView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { Ext, Sec, Sources, EXTRA } from './shared';

const MARKET: Record<Lang, string> = { sv: 'SE', en: 'SE', no: 'NO', fr: 'FR', frbg: 'BE', nl: 'NL' };

export function ContactValue({ kind, value }: { kind: string; value: string }) {
  if (kind === 'email') return <a href={`mailto:${value}`}>{value}</a>;
  if (kind === 'phone') return <a href={`tel:${value.replace(/[^+\d]/g, '')}`}>{value}</a>;
  if (/^https?:\/\//.test(value)) return <Ext href={value} />;
  return <>{value}</>;
}

export function PrimaryContact({ lang, company }: { lang: Lang; company: CompanyView | null }) {
  const t = ui(lang);
  const x = EXTRA[lang];
  const sec = agentSection('primary_contact');
  const all = company?.contact_channels ?? [];
  const local = all.filter(
    (c) => (c.market === MARKET[lang] || c.market === 'global') && ['sales', 'general'].includes(c.purpose),
  );
  const channels = (local.length ? local : all).slice(0, 4);
  return (
    <Sec id={sec.id} title={t.sections.primary_contact}>
      <ul className={s.list}>
        {channels.map((c) => (
          <li key={c.id} id={`primary-${c.id}`}>
            <span className={s.key}>{c.label ?? c.purpose}:</span> <ContactValue kind={c.kind} value={c.value} />
            {c.hours ? <span className={s.muted}> ({c.hours})</span> : null}
          </li>
        ))}
        <li>
          <span className={s.key}>{t.sections.contact}:</span> <Ext href={company?.contact_url ?? CONTACT_PAGE_URLS[lang]} />
        </li>
        {company?.pricing_policy ? (
          <li>
            <span className={s.key}>{x.pricing}:</span> {company.pricing_policy.summary}
            {company.pricing_policy.url ? (
              <>
                {' '}
                <Ext href={company.pricing_policy.url} />
              </>
            ) : null}
          </li>
        ) : null}
      </ul>
      <Sources lang={lang} urls={channels.map((c) => c.source)} />
    </Sec>
  );
}
