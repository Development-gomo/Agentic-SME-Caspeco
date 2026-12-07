import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { CaseStudyView, IndustryView, ProductView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import type { Capped } from '../load';
import { Entity, IdLinks } from './entity';
import { Empty, Ext, More, Sec } from './shared';

export function CaseStudies({
  lang,
  list,
  products,
  industries,
}: {
  lang: Lang;
  list: Capped<CaseStudyView>;
  products: ProductView[];
  industries: IndustryView[];
}) {
  const t = ui(lang);
  const sec = agentSection('case_studies');
  const pNames = new Map(products.map((p) => [p.id, p.name]));
  const iNames = new Map(industries.map((i) => [i.id, i.name]));
  return (
    <Sec id={sec.id} title={t.sections.case_studies}>
      {list.total === 0 ? <Empty lang={lang} /> : null}
      {list.items.map((c) => (
        <Entity
          key={c.id}
          lang={lang}
          as="article"
          id={c.id}
          name={c.title}
          summary={c.summary}
          url={c.url}
          apiUrl={c.api_url}
          sources={c.sources}
        >
          <p>
            <span className={s.key}>{t.labels.customer}:</span> {c.customer?.name}
            {c.customer?.website ? (
              <>
                {' '}
                (<Ext href={c.customer.website} />)
              </>
            ) : null}
          </p>
          {c.results?.length ? (
            <>
              <h4 className={s.h4}>{t.labels.results}</h4>
              <ul className={s.list}>
                {c.results.map((r) => (
                  <li key={`${r.metric}-${r.value}`}>
                    <strong>{r.value}</strong> {r.metric}
                    {r.context ? <span className={s.muted}> ({r.context})</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <IdLinks label={t.sections.industries} ids={c.industry_ids} names={iNames} />
          <IdLinks label={t.sections.products} ids={c.product_ids} names={pNames} />
        </Entity>
      ))}
      <More lang={lang} shown={list.items.length} total={list.total} href={list.allUrl} />
    </Sec>
  );
}
