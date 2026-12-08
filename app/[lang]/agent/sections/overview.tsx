import { agentSection, LANG_NAMES, ui, type Lang } from '../../../../lib/agent/i18n';
import type { CompanyView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { Ext, Empty, Sec, Sources, EXTRA } from './shared';

export function Overview({ lang, company }: { lang: Lang; company: CompanyView | null }) {
  const t = ui(lang);
  const x = EXTRA[lang];
  const sec = agentSection('overview');
  if (!company) {
    return (
      <Sec id={sec.id} title={t.sections.overview}>
        <Empty lang={lang} />
      </Sec>
    );
  }
  return (
    <Sec id={sec.id} title={t.sections.overview}>
      <div id={company.id}>
        <h3 className={s.h3}>
          {company.name}
          {company.legal_name && company.legal_name !== company.name ? ` (${company.legal_name})` : ''}
        </h3>
        {company.tagline ? <p className={s.lead}>{company.tagline}</p> : null}
        <p>{company.description}</p>
        <dl className={s.kv}>
          <dt>URL</dt>
          <dd>
            <Ext href={company.url} />
          </dd>
          {company.about_url ? (
            <>
              <dt>{t.sections.overview}</dt>
              <dd>
                <Ext href={company.about_url} />
              </dd>
            </>
          ) : null}
          {company.org_number ? (
            <>
              <dt>Org. no.</dt>
              <dd>{company.org_number}</dd>
            </>
          ) : null}
          {company.founded ? (
            <>
              <dt>Founded</dt>
              <dd>
                {company.founded.year} (<Ext href={company.founded.source} />)
              </dd>
            </>
          ) : null}
          {company.markets?.length ? (
            <>
              <dt>{x.markets}</dt>
              <dd>
                {company.markets.map((m) => `${m.country} (${m.languages.map((l) => LANG_NAMES[l]).join(', ')})`).join('; ')}
              </dd>
            </>
          ) : null}
        </dl>
      </div>

      {company.facts?.length ? (
        <>
          <h3 className={s.h3}>{x.facts}</h3>
          <ul className={s.list}>
            {company.facts.map((f) => (
              <li key={f.id} id={f.id}>
                {f.statement}
                {f.value !== undefined && f.value !== '' ? (
                  <span className={s.muted}>
                    {' '}
                    [{f.value}
                    {f.unit ? ` ${f.unit}` : ''}
                    {f.as_of ? `, ${f.as_of}` : ''}]
                  </span>
                ) : null}{' '}
                <span className={s.muted}>
                  <Ext href={f.source} />
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {company.leadership?.length ? (
        <>
          <h3 className={s.h3}>{x.people}</h3>
          {company.leadership.map((p) => (
            <section key={p.id} id={p.id} className={s.item}>
              <h4 className={s.h4}>{p.name}</h4>
              <p>{p.title}</p>
              {p.linkedin ? (
                <p>
                  <Ext href={p.linkedin} />
                </p>
              ) : null}
              <Sources lang={lang} urls={[p.source]} />
            </section>
          ))}
        </>
      ) : null}

      {company.socials?.length ? (
        <>
          <h3 className={s.h3}>{x.socials}</h3>
          <ul className={s.list}>
            {company.socials.map((so) => (
              <li key={so.url}>
                <span className={s.key}>{so.platform}:</span> <Ext href={so.url} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <Sources lang={lang} urls={company.sources} id="overview-sources" />
    </Sec>
  );
}
