import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { ProductView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { Entity } from './entity';
import { Empty, Sec } from './shared';

/**
 * Compact product list: name, summary and feature names. Feature descriptions and the long description
 * live in the per-product JSON endpoint (linked on every product) and in llms-full.txt, which keeps the
 * page small (review R-06).
 */
export function Products({ lang, items }: { lang: Lang; items: ProductView[] }) {
  const t = ui(lang);
  const sec = agentSection('products');
  return (
    <Sec id={sec.id} title={t.sections.products}>
      {items.length === 0 ? <Empty lang={lang} /> : null}
      {items.map((p) => (
        <Entity
          key={p.id}
          lang={lang}
          id={p.id}
          name={p.name}
          summary={p.summary || p.description}
          url={p.url}
          apiUrl={p.api_url}
          sources={p.sources}
        >
          {p.features?.length ? (
            <p>
              <span className={s.key}>{t.labels.features}:</span> {p.features.map((f) => f.name).join(' · ')}
            </p>
          ) : null}
        </Entity>
      ))}
    </Sec>
  );
}
