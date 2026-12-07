import { DEVELOPER_PORTAL_URL, endpointUrl } from '../../../../lib/agent/config';
import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import type { SupportView } from '../../../../lib/agent/types';
import s from '../agent.module.css';
import { Entity } from './entity';
import { Ext, Sec } from './shared';

export function Support({ lang, items }: { lang: Lang; items: SupportView[] }) {
  const t = ui(lang);
  const sec = agentSection('support');
  return (
    <Sec id={sec.id} title={t.sections.support}>
      {items.map((r) => (
        <Entity key={r.id} lang={lang} id={r.id} name={r.name} summary={r.description} url={r.url} sources={r.sources} />
      ))}
      <ul className={s.list}>
        <li>
          <span className={s.key}>Developer portal:</span> <Ext href={DEVELOPER_PORTAL_URL} />
        </li>
        <li>
          <span className={s.key}>{t.labels.json_endpoint}:</span> <Ext href={`${endpointUrl('support')}?lang=${lang}`} />
        </li>
      </ul>
    </Sec>
  );
}
