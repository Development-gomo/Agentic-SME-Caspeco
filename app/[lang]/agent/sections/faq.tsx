import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { FaqView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import type { Capped } from '../load';
import { Empty, More, Sec, Sources } from './shared';

/**
 * Answers are always in the HTML (never behind client-side accordions), so crawlers and agents see them.
 * Capped selection (one question per topic first, see load.ts); the full FAQ is linked as JSON.
 */
export function Faq({ lang, list }: { lang: Lang; list: Capped<FaqView> }) {
  const sec = agentSection('faq');
  return (
    <Sec id={sec.id} title={ui(lang).sections.faq}>
      {list.total === 0 ? <Empty lang={lang} /> : null}
      {list.items.map((f) => (
        <details key={f.id} id={f.id} className={s.faq}>
          <summary>{f.q}</summary>
          <p>{f.a}</p>
          <Sources lang={lang} urls={[f.source_url]} />
        </details>
      ))}
      <More lang={lang} shown={list.items.length} total={list.total} href={list.allUrl} />
    </Sec>
  );
}
