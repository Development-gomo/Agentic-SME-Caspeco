import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { CompanyView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { Empty, Sec, EXTRA } from './shared';

export function QuickAnswer({ lang, company }: { lang: Lang; company: CompanyView | null }) {
  const sec = agentSection('quick_answer');
  const bullets = company?.quick_answer ?? [];
  return (
    <Sec id={sec.id} title={ui(lang).sections.quick_answer}>
      {bullets.length ? (
        <ul className={s.list}>
          {bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      ) : (
        <Empty lang={lang} />
      )}
      {company?.sources?.length ? (
        // Same company record as the overview: its sources are listed once, under the overview.
        <p className={s.src}>
          <span className={s.key}>{ui(lang).labels.sources}:</span> <a href="#overview-sources">{EXTRA[lang].company_sources}</a>
        </p>
      ) : null}
    </Sec>
  );
}
