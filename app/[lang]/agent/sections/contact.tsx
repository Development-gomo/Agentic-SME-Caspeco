import { CONTACT_PAGE_URLS } from '../../../../lib/agent/config';
import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { CompanyView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { ContactValue } from './primary-contact';
import { Ext, Sec, Sources, EXTRA } from './shared';

function addressLines(a: { street?: string; postal_code?: string; city?: string; country?: unknown }): string[] {
  return [a.street, [a.postal_code, a.city].filter(Boolean).join(' '), a.country ? String(a.country) : ''].filter(Boolean) as string[];
}

export function Contact({ lang, company }: { lang: Lang; company: CompanyView | null }) {
  const t = ui(lang);
  const x = EXTRA[lang];
  const sec = agentSection('contact');
  // Same channel published twice for one market (e.g. a support phone listed on two pages): show it once.
  const channels = (company?.contact_channels ?? []).filter(
    (c, i, all) => all.findIndex((d) => d.market === c.market && d.purpose === c.purpose && d.kind === c.kind && d.value === c.value) === i,
  );
  const offices = company?.offices ?? [];
  const hq = company?.hq;
  return (
    <Sec id={sec.id} title={t.sections.contact}>
      <address className={s.address}>
        <strong>{company?.legal_name ?? company?.name ?? 'Caspeco'}</strong>
        {hq?.city ? (
          <>
            <br />
            <span className={s.key}>{t.labels.address}:</span> {addressLines(hq).join(', ')}
          </>
        ) : null}
        {channels.map((c) => (
          <span key={c.id} id={c.id}>
            <br />
            <span className={s.key}>
              {c.label ?? c.purpose} ({c.market}, {c.kind}):
            </span>{' '}
            <ContactValue kind={c.kind} value={c.value} />
          </span>
        ))}
        <br />
        <Ext href={company?.contact_url ?? CONTACT_PAGE_URLS[lang]} />
      </address>
      {offices.length ? (
        <>
          <h3 className={s.h3}>{x.offices}</h3>
          {offices.map((o) => (
            <address key={o.id} id={o.id} className={s.address}>
              <strong>{o.name ?? o.address.city}</strong> ({o.kind})
              <br />
              {addressLines(o.address).join(', ')}
              {o.phone ? (
                <>
                  <br />
                  <span className={s.key}>{t.labels.phone}:</span> <ContactValue kind="phone" value={o.phone} />
                </>
              ) : null}
              {o.email ? (
                <>
                  <br />
                  <span className={s.key}>{t.labels.email}:</span> <ContactValue kind="email" value={o.email} />
                </>
              ) : null}
              <br />
              <span className={s.src}>
                <span className={s.key}>{t.labels.source}:</span> <Ext href={o.source} />
              </span>
            </address>
          ))}
        </>
      ) : null}
      <Sources lang={lang} urls={[...channels.map((c) => c.source), hq?.source ?? ''].filter(Boolean)} />
    </Sec>
  );
}
