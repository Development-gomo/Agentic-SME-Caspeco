import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { CaseStudyView, IndustryView, ProductView } from '../../../../lib/agent/types';
import { Entity, IdLinks } from './entity';
import { Empty, Sec } from './shared';

/** Summary per industry (the long description is in /agent/v1/industries.json and llms-full.txt). */
export function Industries({
  lang,
  items,
  products,
  cases,
}: {
  lang: Lang;
  items: IndustryView[];
  products: ProductView[];
  cases: CaseStudyView[];
}) {
  const t = ui(lang);
  const sec = agentSection('industries');
  const pNames = new Map(products.map((p) => [p.id, p.name]));
  const cNames = new Map(cases.map((c) => [c.id, c.customer?.name ?? c.title]));
  return (
    <Sec id={sec.id} title={t.sections.industries}>
      {items.length === 0 ? <Empty lang={lang} /> : null}
      {items.map((x) => (
        <Entity key={x.id} lang={lang} id={x.id} name={x.name} summary={x.summary || x.description} url={x.url} sources={x.sources}>
          <IdLinks label={t.sections.products} ids={x.product_ids} names={pNames} />
          <IdLinks label={t.sections.case_studies} ids={x.case_study_ids} names={cNames} />
        </Entity>
      ))}
    </Sec>
  );
}
