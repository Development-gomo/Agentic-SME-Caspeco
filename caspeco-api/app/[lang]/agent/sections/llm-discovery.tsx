import { absUrl, AGENT_PAGE_URLS, URLS } from '../../../../lib/agent/config';
import { agentSection, BCP47, LANG_NAMES, LANGS, ui, type Lang } from '../../../../lib/agent/i18n';
import s from '../agent.module.css';
import { Ext, Sec } from './shared';

/** Keep this list as-is (maintenance rule): the discovery block is stable. */
export function LlmDiscovery({ lang }: { lang: Lang }) {
  const t = ui(lang);
  const sec = agentSection('discovery');
  const rows: [string, string][] = [
    ['llms.txt', URLS.llmsTxt],
    ['llms-full.txt', URLS.llmsFullTxt],
    ['ai.txt', URLS.aiTxt],
    ['OpenAPI 3.1 (JSON)', URLS.openapi],
    ['REST API index', URLS.apiIndex],
    ['MCP server (Streamable HTTP)', URLS.mcp],
    ['API catalog (APIs.json)', URLS.apiCatalog],
    ['/.well-known/api-catalog (RFC 9727)', URLS.wellKnownApiCatalog],
    ['/.well-known/ard.json', absUrl('/.well-known/ard.json')],
    ['Sitemap', URLS.sitemap],
  ];
  return (
    <Sec id={sec.id} title={t.sections.discovery}>
      <h3 className={s.h3}>Agent pages</h3>
      <ul className={s.list}>
        {LANGS.map((l) => (
          <li key={l}>
            <span className={s.key}>{LANG_NAMES[l]} ({BCP47[l]}):</span> <Ext href={AGENT_PAGE_URLS[l]} />
          </li>
        ))}
      </ul>
      <h3 className={s.h3}>Resources</h3>
      <ul className={s.list}>
        {rows.map(([label, url]) => (
          <li key={url}>
            <span className={s.key}>{label}:</span> <Ext href={url} />
          </li>
        ))}
      </ul>
    </Sec>
  );
}
