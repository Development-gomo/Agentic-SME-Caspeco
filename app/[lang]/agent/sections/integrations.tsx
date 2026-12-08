import { AGENT_PAGE_URLS, endpointUrl } from '../../../../lib/agent/config';
import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { IntegrationCategoryView, IntegrationView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import type { Capped } from '../load';
import { Entity } from './entity';
import { Ext, More, Sec, EXTRA } from './shared';

/**
 * Integration categories (all, with counts), then a capped selection of partners (one per category first,
 * see load.ts) grouped by category. The full list is linked as JSON.
 */
export function Integrations({
  lang,
  list,
  categories,
  ownPageUrl,
}: {
  lang: Lang;
  list: Capped<IntegrationView>;
  categories: IntegrationCategoryView[];
  ownPageUrl?: string;
}) {
  const t = ui(lang);
  const x = EXTRA[lang];
  const sec = agentSection('integrations');

  if (list.total === 0) {
    // fr / frbg / nl publish no partner pages: say so and point at this language's own integrations page, or the English list.
    return (
      <Sec id={sec.id} title={t.sections.integrations}>
        <p className={s.muted}>{x.no_integrations}</p>
        <ul className={s.list}>
          {ownPageUrl ? (
            <li>
              <span className={s.key}>{x.see_list}:</span> <Ext href={ownPageUrl} />
            </li>
          ) : null}
          <li>
            <span className={s.key}>{x.see_english}:</span> <Ext href={`${endpointUrl('integrations')}?lang=en`} />
          </li>
          <li>
            <span className={s.key}>English agent page:</span> <Ext href={`${AGENT_PAGE_URLS.en}#integrations`} />
          </li>
        </ul>
      </Sec>
    );
  }

  const known = new Map(categories.map((c) => [c.id, c]));
  const catOf = (it: IntegrationView) => (it.category_ids ?? []).find((c) => known.has(c)) ?? 'integration-category-other';
  const shown = new Map<string, IntegrationView[]>();
  for (const it of list.items) shown.set(catOf(it), [...(shown.get(catOf(it)) ?? []), it]);
  const groups = [...categories.map((c) => c.id), 'integration-category-other']
    .filter((id) => shown.has(id))
    .map((id) => ({ id, name: known.get(id)?.name ?? t.labels.category, list: shown.get(id)! }));

  return (
    <Sec id={sec.id} title={t.sections.integrations}>
      {categories.length ? (
        <ul className={s.cols}>
          {categories.map((c) => (
            <li key={c.id} id={c.id}>
              {c.url ? <a href={c.url}>{c.name}</a> : c.name}
            </li>
          ))}
        </ul>
      ) : null}
      {groups.map((g) => (
        <section key={g.id} className={s.group}>
          <h3 className={s.h3}>{g.name}</h3>
          {g.list.map((it) => (
            <Entity key={it.id} lang={lang} as="article" id={it.id} name={it.name} summary={it.summary} url={it.url} sources={it.sources}>
              {it.partner_website ? (
                <p>
                  <span className={s.key}>{t.labels.partner_website}:</span> <Ext href={it.partner_website} />
                </p>
              ) : null}
            </Entity>
          ))}
        </section>
      ))}
      <More lang={lang} shown={list.items.length} total={list.total} href={list.allUrl} />
    </Sec>
  );
}
