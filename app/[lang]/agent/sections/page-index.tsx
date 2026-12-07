import { URLS } from '../../../../lib/agent/config';
import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import s from '../agent.module.css';
import { Ext, Sec, EXTRA } from './shared';

/**
 * Pointer only (review R-06): the full page index (hundreds of rows per language) lives in
 * /agent/v1/pages.json and the sitemap, not in this page's HTML. The section id stays for stable anchors.
 */
export function PageIndex({ lang, count, pagesUrl }: { lang: Lang; count: number; pagesUrl: string }) {
  const t = ui(lang);
  const sec = agentSection('page_index');
  return (
    <Sec id={sec.id} title={t.sections.page_index}>
      <p>{EXTRA[lang].page_index.replace('{total}', String(count))}</p>
      <ul className={s.list}>
        <li>
          <span className={s.key}>{t.labels.json_endpoint}:</span> <Ext href={pagesUrl} />
        </li>
        <li>
          <span className={s.key}>Sitemap:</span> <Ext href={URLS.sitemap} />
        </li>
      </ul>
    </Sec>
  );
}
