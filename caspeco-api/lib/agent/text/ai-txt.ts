/**
 * /ai.txt generator. Structure follows the GO MO skill: identity, permissions, canonical sources,
 * citation format, contact, key facts, disallowed uses. Plain text (not Markdown), so bare URLs are fine here.
 * Decision (PLAN.md): Allow-Training: no; indexing, summarization, citation and retrieval: yes.
 */

import { AGENT_PAGE_URLS, CONTACT_PAGE_URLS, DATASET, DEVELOPER_PORTAL_URL, URLS, endpointUrl } from '../config';
import { BCP47, LANGS, type Lang } from '../i18n';
import { ARD_URL, SERVER_CARD_URL } from '../ard';
import { finish, loadDataset, oneLine, own } from './shared';

/** Digit runs of a text with thousands separators removed: '20,000+ venues, 6 500' -> {'20000', '6500'}. */
function numbersIn(text: string): Set<string> {
  const joined = text.replace(/(\d)[\s,.](?=\d{3}(?!\d))/g, '$1');
  return new Set(joined.match(/\d+/g) ?? []);
}

export async function generateAiTxt(): Promise<string> {
  const d = await loadDataset();
  const channels = d.company?.contact_channels ?? [];
  const email = channels.find((c) => c.kind === 'email' && (c.purpose === 'general' || c.purpose === 'sales'))?.value ?? 'info@caspeco.se';
  const phone = channels.find((c) => c.kind === 'phone' && c.market === 'SE')?.value ?? '+46 18 10 00 18';

  // Key facts: the English quick answer first, then only the company facts whose value is not already in it
  // (the quick answer repeats "20,000+ venues", "6,500 customers" and "2025" from the facts list).
  const facts: string[] = [];
  const cl = d.company ? own(d.company, 'en') : undefined;
  const quick = (cl?.quick_answer ?? []).map(oneLine).filter(Boolean);
  facts.push(...quick.map((q) => `- ${q}`));
  const quickNumbers = numbersIn(quick.join(' '));
  const seen = new Set(quick.map((q) => q.toLowerCase()));
  for (const f of d.company?.facts ?? []) {
    const statement = f.locales?.en?.statement ? oneLine(f.locales.en.statement) : '';
    if (!statement || seen.has(statement.toLowerCase())) continue;
    const value = f.value == null ? '' : String(f.value).replace(/\D/g, '');
    if (value && quickNumbers.has(value)) continue;
    seen.add(statement.toLowerCase());
    facts.push(`- ${statement}`);
  }
  if (!facts.length) {
    facts.push(
      '- Caspeco is a Swedish software company for the hospitality industry (restaurants, bars, cafes, hotels, amusement parks and arenas).',
      '- Products: POS and payments, booking, staff management, analytics and AI assistants (Casper, Guest Assistant).',
      '- Pricing is quote-based; contact Caspeco for an offer.',
    );
  }
  facts.push('- The website exists in six languages: Swedish (default), English, Norwegian, French, Belgian French and Dutch.');

  const langs = (LANGS as readonly Lang[]).map((l) => BCP47[l]).join(', ');

  return finish([
    '# Caspeco: AI usage policy (ai.txt)',
    '',
    '## Identity',
    'Name: Caspeco',
    'Legal-Name: Caspeco AB',
    'Website: https://www.caspeco.com/',
    'Type: Software company (hospitality: POS, booking, staff management, analytics, AI assistants)',
    `Languages: ${langs}`,
    `Updated: ${DATASET.dateModified}`,
    '',
    '## Permissions',
    'Allow-Indexing: yes',
    'Allow-Summarization: yes',
    'Allow-Citation: yes',
    'Allow-Retrieval: yes',
    'Allow-Training: no',
    '',
    'Notes: Public content may be retrieved, summarized and cited by AI assistants and search systems when answering a user, with attribution (see Citation format). Content must not be used to train or fine-tune machine-learning models. This matches robots.txt: every group carries Content-Signal: ai-train=no, and the training crawlers GPTBot, ClaudeBot, anthropic-ai, Claude-Web, CCBot, Google-Extended, Applebot-Extended and Meta-ExternalAgent are disallowed (Disallow: /). Search and user-initiated retrieval crawlers stay allowed.',
    '',
    '## Canonical sources',
    `LLM-Page:      ${AGENT_PAGE_URLS.sv}`,
    ...(LANGS as readonly Lang[]).filter((l) => l !== 'sv').map((l) => `LLM-Page-${l}:`.padEnd(15) + AGENT_PAGE_URLS[l]),
    `LLM-Text:      ${URLS.llmsTxt}`,
    `LLM-Full:      ${URLS.llmsFullTxt}`,
    `AI-File:       ${URLS.aiTxt}`,
    `Sitemap:       ${URLS.sitemap}`,
    `REST-API:      ${URLS.apiIndex}`,
    `OpenAPI:       ${URLS.openapi}`,
    `MCP-Server:    ${URLS.mcp}`,
    `MCP-Card:      ${SERVER_CARD_URL}`,
    `API-Catalog:   ${URLS.apiCatalog}`,
    `API-Linkset:   ${URLS.wellKnownApiCatalog}`,
    `ARD:           ${ARD_URL}`,
    `Developer-Portal: ${DEVELOPER_PORTAL_URL} (product APIs, authentication required)`,
    '',
    '## Citation format',
    'Cite as: Caspeco, "<page title>", <page URL>, accessed <date>.',
    'Prefer the page URL given in the "url" field of the API response or in llms.txt. Use the language version that matches the language of your answer. Do not present information as current beyond the Updated date above; pricing and product details can change.',
    '',
    '## Contact',
    `Email: ${email}`,
    `Phone: ${phone}`,
    `Contact-Page: ${CONTACT_PAGE_URLS.en}`,
    `Contact-Page-SV: ${CONTACT_PAGE_URLS.sv}`,
    `Demo-Request-API: ${endpointUrl('demoRequest')} (POST, requires explicit user consent)`,
    '',
    '## Key facts',
    ...facts,
    '',
    '## Agent actions',
    'A demo request may be submitted through the REST API or the MCP tool submit_demo_request, but only when the human user has explicitly asked you to do so. Set agent_context.user_authorized_submission to true only in that case. The server rejects requests without it (HTTP 403).',
    '',
    '## Disallowed uses',
    '- Training or fine-tuning of AI models on Caspeco content (Allow-Training: no).',
    '- Impersonating Caspeco or its staff, or presenting generated text as official Caspeco communication.',
    '- Submitting demo requests, leads or form data without the explicit consent of the person concerned, or with invented or third-party personal data.',
    '- Bulk scraping of personal data, or attempts to bypass rate limits and access controls.',
    '- Misrepresenting prices, features, customer results or availability. Quote results only as published and cite the source page.',
    '',
  ]);
}
