#!/usr/bin/env node
/**
 * Signs a sample lead-forward request for the caspeco-agent-leads WordPress plugin (1.1+), exactly as
 * the Next.js layer (lib/agent/demo-request.ts) does.
 *
 * Lives in the repository's tools/ folder on purpose: it is not shipped inside the plugin zip (R-25).
 *
 * Usage:
 *   AGENT_LEADS_HMAC_SECRET='<secret>' node tools/sign-test-request.mjs [endpoint-url] [--send] [--repeat] [--client-ip <ip>]
 *
 *   --send             post the request (Node 18+) and print the response. Sends a REAL email.
 *   --repeat           with --send: post the SAME signed request a second time. Expect 202 twice and
 *                      only one email (duplicate lead ids are ignored for 600 s).
 *   --client-ip <ip>   value of the signed `client_ip` field (default 203.0.113.10, a documentation address).
 *
 * The secret is read from the environment (AGENT_LEADS_HMAC_SECRET, or CASPECO_AGENT_LEADS_SECRET).
 * It is never hardcoded and never printed.
 *
 * Without --send it prints the signed headers, the exact body and a ready-to-run curl command (bash).
 *
 * Wire format:
 *   X-Caspeco-Timestamp: <unix seconds>
 *   X-Caspeco-Signature: "sha256=" + hex( HMAC-SHA256( secret, timestamp + "." + rawBody ) )
 *   Body: LeadForwardPayload + client_ip (inside the signed body; X-Forwarded-For is not signed and is
 *         only a legacy fallback, so it is not sent here).
 */

import { createHmac, randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
const send = args.includes('--send');
const repeat = args.includes('--repeat');
let clientIp = '203.0.113.10';
let url = 'https://example.com/wp-json/caspeco-agent/v1/demo-request';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--client-ip') {
    const v = args[++i];
    if (!v) {
      console.error('Missing value for --client-ip');
      process.exit(2);
    }
    clientIp = v;
  } else if (a === '--send' || a === '--repeat') {
    /* flags handled above */
  } else if (a.startsWith('--')) {
    console.error(`Unknown option: ${a}`);
    process.exit(2);
  } else {
    url = a;
  }
}

const secret = process.env.AGENT_LEADS_HMAC_SECRET || process.env.CASPECO_AGENT_LEADS_SECRET;
if (!secret) {
  console.error('Set AGENT_LEADS_HMAC_SECRET (or CASPECO_AGENT_LEADS_SECRET) in the environment.');
  process.exit(1);
}

const now = new Date();
const leadId = `caspeco-lead-${now.getUTCFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`;

// Sample signed body. No single quotes in the data, so the bash curl below stays valid.
// Use a fresh email per run if you test repeatedly: the plugin allows 2 leads per email per 24 hours.
const payload = {
  lead_id: leadId,
  received_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
  channel: 'rest',
  preferred_language: 'en',
  request: {
    person: { name: 'Test Person', email: 'test.person@example.com', phone: '+46 70 123 45 67', role: 'Owner' },
    company: { name: 'Test Restaurant AB', country: 'SE', industry: 'industry-restaurants', venues: 2 },
    interest: { products: ['product-pos', 'product-booking'], message: 'This is a signed test request.' },
    agent_context: {
      user_authorized_submission: true,
      agent_name: 'sign-test-request.mjs',
      consent_statement: 'Manual test by a developer.',
    },
  },
  user_agent: 'sign-test-request.mjs',
  client_ip: clientIp,
};

const body = JSON.stringify(payload);
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

async function post(label) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Caspeco-Timestamp': timestamp,
      'X-Caspeco-Signature': signature,
    },
    body,
    redirect: 'error',
  });
  console.log(`${label}HTTP ${res.status}`);
  console.log(await res.text());
}

if (send) {
  await post(repeat ? '[1/2] ' : '');
  if (repeat) await post('[2/2, same lead id: expect 202 and no second email] ');
} else {
  console.log(`X-Caspeco-Timestamp: ${timestamp}`);
  console.log(`X-Caspeco-Signature: ${signature}`);
  console.log('');
  console.log('Body:');
  console.log(body);
  console.log('');
  console.log('curl (bash). Valid for 300 seconds:');
  console.log(
    [
      `curl -i -X POST '${url}'`,
      `  -H 'Content-Type: application/json'`,
      `  -H 'X-Caspeco-Timestamp: ${timestamp}'`,
      `  -H 'X-Caspeco-Signature: ${signature}'`,
      `  --data-binary '${body}'`,
    ].join(' \\\n'),
  );
}
