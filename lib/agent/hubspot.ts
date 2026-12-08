/**
 * Optional HubSpot Forms API adapter for agent demo requests (behind a flag).
 *
 * Enabled only when `AGENT_HUBSPOT_ENABLED=true` AND `AGENT_HUBSPOT_FORM_GUID` is set.
 * Endpoint (portal 144556501, region eu1):
 *   POST https://api-eu1.hsforms.com/submissions/v3/integration/submit/{portalId}/{formGuid}
 * The unauthenticated Forms "submit" endpoint needs no API key.
 *
 * The target form must contain the HubSpot standard contact properties we send:
 *   firstname, lastname, email, phone, company, country, message
 * (fields that are not on the form make HubSpot reject the submission — create a dedicated
 * "AI agent demo request" form with exactly these fields).
 *
 * Failures are logged without PII and never fail the demo request (WordPress email is primary).
 *
 * Consent (R-11): `legalConsentOptions` is sent only when the agent supplied
 * `agent_context.consent_statement` (the user's own instruction), and that statement is quoted in the
 * consent text. Without it, the submission carries no consent claim. `context.ipAddress` is omitted for
 * the MCP channel, where the "client IP" is the AI platform's egress IP, not the person's.
 */

import { AGENT_PAGE_URLS, HUBSPOT, readEnv } from './config';
import type { DemoCountry, LeadForwardPayload } from './types';

export const HUBSPOT_SUBMIT_BASE = `https://api-${HUBSPOT.region}.hsforms.com/submissions/v3/integration/submit`;

/**
 * Consent text stored with the HubSpot submission (legalConsentOptions), followed by the user's own
 * statement as relayed by the agent (see buildConsentText).
 * TODO(Caspeco legal): this wording must be approved by Caspeco legal before AGENT_HUBSPOT_ENABLED=true.
 */
export const HUBSPOT_CONSENT_TEXT =
  'The person explicitly asked an AI agent to send this demo request to Caspeco and was told that ' +
  'Caspeco will process the submitted details under the Caspeco privacy policy to respond to the request.';

const COUNTRY_NAMES: Record<DemoCountry, string> = {
  SE: 'Sweden',
  NO: 'Norway',
  FR: 'France',
  BE: 'Belgium',
  NL: 'Netherlands',
  other: '',
};

export function hubspotEnabled(): boolean {
  return readEnv('hubspotEnabled') === 'true' && !!readEnv('hubspotFormGuid');
}

/** Consent text including the user's statement, or null when the agent sent no consent_statement. */
export function buildConsentText(consentStatement: string | undefined): string | null {
  const statement = consentStatement?.replace(/\s+/g, ' ').trim();
  if (!statement) return null;
  return `${HUBSPOT_CONSENT_TEXT} The user's instruction, as relayed by the AI agent: "${statement.slice(0, 500)}"`;
}

function splitName(full: string): { firstname: string; lastname?: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length < 2) return { firstname: parts[0] ?? full };
  return { firstname: parts[0]!, lastname: parts.slice(1).join(' ') };
}

/** Free-text summary for the standard `message` property. */
function buildMessage(p: LeadForwardPayload): string {
  const r = p.request;
  const lines = [
    r.interest.message ? r.interest.message : '',
    r.interest.products?.length ? `Products: ${r.interest.products.join(', ')}` : '',
    r.company.industry ? `Industry: ${r.company.industry}` : '',
    r.company.venues ? `Venues: ${r.company.venues}` : '',
    r.company.website ? `Website: ${r.company.website}` : '',
    r.person.role ? `Role: ${r.person.role}` : '',
    r.company.country === 'other' ? 'Country: other' : '',
    `Preferred language: ${p.preferred_language}`,
    `Lead id: ${p.lead_id} (submitted via AI agent${r.agent_context.agent_name ? `: ${r.agent_context.agent_name}` : ''}, channel ${p.channel})`,
  ];
  return lines.filter(Boolean).join('\n').slice(0, 5000);
}

export interface HubSpotResult {
  attempted: boolean;
  ok: boolean;
  status?: number;
}

/**
 * Submit the lead to HubSpot. Never throws. 8 s timeout.
 * `ip` is passed as context.ipAddress (HubSpot uses it for geo) on the REST channel only; never logged.
 */
export async function submitToHubSpot(payload: LeadForwardPayload, ctx: { ip?: string } = {}): Promise<HubSpotResult> {
  if (!hubspotEnabled()) return { attempted: false, ok: false };
  const guid = readEnv('hubspotFormGuid') ?? '';
  const r = payload.request;
  const name = splitName(r.person.name);
  const values: Array<[string, string | undefined]> = [
    ['firstname', name.firstname],
    ['lastname', name.lastname],
    ['email', r.person.email],
    ['phone', r.person.phone],
    ['company', r.company.name],
    ['country', COUNTRY_NAMES[r.company.country] || undefined],
    ['message', buildMessage(payload)],
  ];
  const consentText = buildConsentText(r.agent_context.consent_statement);
  const sendIp = payload.channel !== 'mcp' && !!ctx.ip;
  const body = {
    submittedAt: String(Date.parse(payload.received_at) || Date.now()),
    fields: values
      .filter((v): v is [string, string] => typeof v[1] === 'string' && v[1].trim() !== '')
      .map(([name, value]) => ({ objectTypeId: '0-1', name, value })),
    context: {
      pageUri: AGENT_PAGE_URLS[payload.preferred_language],
      pageName: 'Caspeco agent API – submit_demo_request',
      ...(sendIp ? { ipAddress: ctx.ip } : {}),
    },
    ...(consentText
      ? {
          legalConsentOptions: {
            consent: {
              consentToProcess: true,
              text: consentText,
            },
          },
        }
      : {}),
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${HUBSPOT_SUBMIT_BASE}/${HUBSPOT.portalId}/${encodeURIComponent(guid)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!res.ok) {
      console.warn(JSON.stringify({ event: 'hubspot_submit_failed', lead_id: payload.lead_id, status: res.status }));
    }
    return { attempted: true, ok: res.ok, status: res.status };
  } catch (e) {
    console.warn(
      JSON.stringify({
        event: 'hubspot_submit_failed',
        lead_id: payload.lead_id,
        error: e instanceof Error && e.name === 'AbortError' ? 'timeout' : 'network',
      }),
    );
    return { attempted: true, ok: false };
  } finally {
    clearTimeout(timer);
  }
}
