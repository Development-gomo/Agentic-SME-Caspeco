import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { ProductView, SolutionView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { Entity, IdLinks } from './entity';
import { Empty, Sec } from './shared';

export function Solutions({ lang, items, products }: { lang: Lang; items: SolutionView[]; products: ProductView[] }) {
  const t = ui(lang);
  const sec = agentSection('solutions');
  const names = new Map(products.map((p) => [p.id, p.name]));
  return (
    <Sec id={sec.id} title={t.sections.solutions}>
      {items.length === 0 ? <Empty lang={lang} /> : null}
      {items.map((x) => (
        <Entity key={x.id} lang={lang} id={x.id} name={x.name} summary={x.summary} description={x.description} url={x.url} sources={x.sources}>
          {x.benefits?.length ? (
            <ul className={s.list}>
              {x.benefits.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          ) : null}
          <IdLinks label={t.sections.products} ids={x.product_ids} names={names} />
        </Entity>
      ))}
    </Sec>
  );
}
