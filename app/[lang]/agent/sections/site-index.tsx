import { AGENT_PAGE_SECTIONS, ui, type Lang } from '../../../../lib/agent/i18n';
import s from '../agent.module.css';
import { Sec } from './shared';

export function SiteIndex({ lang }: { lang: Lang }) {
  const t = ui(lang);
  return (
    <Sec id="site-index" title={t.sections.site_index}>
      <nav aria-label={t.sections.site_index}>
        <ul className={s.cols}>
          {AGENT_PAGE_SECTIONS.map((sec) => (
            <li key={sec.id}>
              <a href={`#${sec.id}`}>{t.sections[sec.key]}</a>
            </li>
          ))}
        </ul>
      </nav>
    </Sec>
  );
}
