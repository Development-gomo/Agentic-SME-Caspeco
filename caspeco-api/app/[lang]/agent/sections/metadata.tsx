import { AGENT_PAGE_URLS, DATASET, API_VERSION, endpointUrl, URLS } from '../../../../lib/agent/config';
import { agentSection, BCP47, LANG_NAMES, LANGS, ui, type Lang } from '../../../../lib/agent/i18n';
import s from '../agent.module.css';
import { Ext, Sec } from './shared';

export function Metadata({ lang }: { lang: Lang }) {
  const t = ui(lang);
  const sec = agentSection('metadata');
  return (
    <Sec id={sec.id} title={t.sections.metadata}>
      <p>{t.labels.intro}</p>
      <dl className={s.kv}>
        <dt>{t.labels.last_updated}</dt>
        <dd>
          <time dateTime={DATASET.dateModified}>{DATASET.dateModified}</time>
        </dd>
        <dt>Dataset version</dt>
        <dd>{DATASET.version}</dd>
        <dt>API version</dt>
        <dd>{API_VERSION}</dd>
        <dt>{t.labels.language}</dt>
        <dd>
          {LANG_NAMES[lang]} ({BCP47[lang]})
        </dd>
        <dt>Canonical</dt>
        <dd>
          <Ext href={AGENT_PAGE_URLS[lang]} />
        </dd>
        <dt>{t.labels.other_languages}</dt>
        <dd>
          {LANGS.filter((l) => l !== lang).map((l, i) => (
            <span key={l}>
              {i > 0 ? ' · ' : ''}
              <a href={AGENT_PAGE_URLS[l]} hrefLang={BCP47[l]} lang={BCP47[l]}>
                {LANG_NAMES[l]}
              </a>
            </span>
          ))}
        </dd>
        <dt>{t.labels.json_endpoint}</dt>
        <dd>
          <Ext href={`${endpointUrl('index')}?lang=${lang}`} />
          <br />
          <Ext href={`${endpointUrl('company')}?lang=${lang}`} />
          <br />
          <Ext href={`${endpointUrl('products')}?lang=${lang}`} />
        </dd>
        <dt>OpenAPI</dt>
        <dd>
          <Ext href={URLS.openapi} />
        </dd>
      </dl>
    </Sec>
  );
}
