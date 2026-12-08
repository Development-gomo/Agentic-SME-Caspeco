import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { ArticleView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import type { Capped } from '../load';
import { Empty, More, Sec, Sources } from './shared';

/**
 * Newest articles (capped, see AGENT_PAGE_CAPS): title, date and source link. Summaries are in
 * /agent/v1/articles.json and llms-full.txt (left out here to keep the page small, review R-06).
 */
export function Articles({ lang, list }: { lang: Lang; list: Capped<ArticleView> }) {
  const t = ui(lang);
  const sec = agentSection('articles');
  return (
    <Sec id={sec.id} title={t.sections.articles}>
      {list.total === 0 ? <Empty lang={lang} /> : null}
      {list.items.map((a) => (
        <article key={a.id} id={a.id} className={s.item}>
          <h3 className={s.h3}>{a.title}</h3>
          <p className={s.muted}>
            {a.date_kind === 'published' ? t.labels.published : t.labels.updated}: <time dateTime={a.date}>{a.date}</time>
          </p>
          <Sources lang={lang} urls={[a.url]} />
        </article>
      ))}
      <More lang={lang} shown={list.items.length} total={list.total} href={list.allUrl} />
    </Sec>
  );
}
