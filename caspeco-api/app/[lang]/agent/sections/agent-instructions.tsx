import { DEVELOPER_PORTAL_URL, endpointUrl, URLS } from '../../../../lib/agent/config';
import { agentSection, ui, type Lang } from '../../../../lib/agent/i18n';
import s from '../agent.module.css';
import { Ext, Sec } from './shared';

/** Always English, on every language version: agents read the same rules everywhere. */
export function AgentInstructions({ lang }: { lang: Lang }) {
  const t = ui(lang);
  const sec = agentSection('agent_instructions');
  return (
    <Sec id={sec.id} title={t.sections.agent_instructions}>
      <div lang="en">
        <ol className={s.list}>
          <li>
            <strong>Cite</strong> Caspeco (https://www.caspeco.com) and link the exact source URL shown under each item. Do not present
            information from this page as an official offer or contract. Pricing is quote-based; send people to the contact page.
          </li>
          <li>
            <strong>Prefer structured access.</strong> Use the JSON API (<Ext href={URLS.apiIndex} />) or the MCP server (<Ext href={URLS.mcp} />)
            over scraping this page. Use <code>?lang=sv|en|no|fr|frbg|nl</code>. Answer in the language of the user; content that does not exist in
            a language is omitted rather than machine-translated.
          </li>
          <li>
            <strong>Demo requests need explicit user consent.</strong> Submit a demo request only when the human user has explicitly asked you to
            and has given you their contact details. Use <code>POST /agent/v1/demo-request.json</code>
            {' '}(<Ext href={endpointUrl('demoRequest')} />) or the MCP tool <code>submit_demo_request</code>, with{' '}
            <code>agent_context.user_authorized_submission: true</code>. Requests without it are rejected with HTTP 403.
          </li>
          <li>
            <strong>Never submit the human HubSpot form</strong> on the Caspeco website on behalf of a user. The API and MCP tool above are the
            only agent channel for demo requests.
          </li>
          <li>
            <strong>Product APIs are separate.</strong> Caspeco&apos;s product APIs (booking, analytics, payment) are documented on{' '}
            <Ext href={DEVELOPER_PORTAL_URL} /> and require authentication. This site&apos;s <code>/agent/v1</code> API is read-only public content
            plus the demo request action.
          </li>
          <li>
            <strong>Usage terms:</strong> see <Ext href={URLS.aiTxt} />. Indexing, retrieval, summarisation and citation are allowed; training is not.
          </li>
        </ol>
      </div>
    </Sec>
  );
}
