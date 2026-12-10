'use strict';
// Tests for code-nodes/module-3b-refund-decision/09-build-messages.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-3b-refund-decision/09-build-messages.js';
const REC = { recorded: true, request_row_id: 77, request_reference: 'test-rr-1', decision: 'approved', requested_resolution: 'refund',
  refund_amount: 2499, customer_email: 'priya.sharma@example.com', customer_first_name: 'Priya', order_number: '#T6001',
  product_title: 'Stride Lite Running Shoes', currency: 'INR' };
const VAL = { ok: true, errors: [], decision: 'approved', decided_by: 'Asha', notes: '', token_hash: 'h'.repeat(64) };

async function run({ rec = {}, val = {}, sim = { refund_reference: 'SIM-77-abcdef12', refund_status: 'simulated', amount: 2499 },
  saved = { request_row_id: 77, refund_status: 'simulated', refund_reference: 'SIM-77-abcdef12', order_payment_status: 'refunded' } } = {}) {
  const nodes = { 'Record decision': { json: { ...REC, ...rec } }, 'Validate decision': { json: { ...VAL, ...val } } };
  if (sim) nodes['Simulate refund'] = { json: sim };
  if (saved !== undefined) nodes['Save refund result'] = saved === null ? { json: {}, isExecuted: true } : { json: saved };
  return (await runCodeNode(FILE, { input: [saved || REC], nodes }))[0];
}

test('messages: approved refund email has the amount, says simulated, and is verified', async () => {
  const r = await run();
  assert.equal(r.verified, true);
  assert.equal(r.email.to, 'priya.sharma@example.com');
  assert.equal(r.email.subject, 'Your refund for order #T6001 has been approved');
  assert.match(r.email.text, /^Hi Priya,/);
  assert.match(r.email.text, /₹2,499 \(simulated refund, reference SIM-77-abcdef12\)/);
  assert.match(r.slack_text, /^✅ Approved by Asha · test-rr-1 · ₹2,499 simulated refund SIM-77-abcdef12/);
  assert.match(r.page_html, /Approved/);
  assert.match(r.page_html, /SIM-77-abcdef12/);
});

test('messages: verified false when the read-back reference differs or nothing was read back', async () => {
  assert.equal((await run({ saved: { request_row_id: 77, refund_status: 'simulated', refund_reference: 'SIM-77-00000000' } })).verified, false);
  assert.equal((await run({ saved: null })).verified, false);
  assert.equal((await run({ saved: { request_row_id: 77, refund_status: 'failed', refund_reference: null } })).verified, false);
});

test('messages: approved exchange → approval without an amount, verified (no refund needed)', async () => {
  const r = await run({ rec: { requested_resolution: 'exchange', refund_amount: null }, sim: null, saved: undefined });
  assert.equal(r.verified, true);
  assert.equal(r.email.subject, 'Your return for order #T6001 has been approved');
  assert.doesNotMatch(r.email.text, /₹|refund/i);
  assert.match(r.slack_text, /exchange \(no money moves\)/);
});

test('messages: rejected email has the reason; Slack quotes it', async () => {
  const r = await run({ rec: { decision: 'rejected' }, val: { decision: 'rejected', notes: 'The shoes were worn outdoors.' }, sim: null, saved: undefined });
  assert.equal(r.verified, true);
  assert.equal(r.email.subject, 'About your return request for order #T6001');
  assert.match(r.email.text, /The shoes were worn outdoors\./);
  assert.doesNotMatch(r.email.text, /₹/);
  assert.match(r.slack_text, /^❌ Rejected by Asha · test-rr-1 · "The shoes were worn outdoors\."/);
  assert.match(r.page_html, /Rejected/);
});

test('messages: approver text escaped for Slack mrkdwn and HTML', async () => {
  const r = await run({ rec: { decision: 'rejected' }, val: { decision: 'rejected', decided_by: '<!channel>', notes: '<script>x</script> & <http://e|f>' }, sim: null, saved: undefined });
  assert.doesNotMatch(r.slack_text, /<!channel>|<script>|<http:\/\/e/);
  assert.match(r.slack_text, /&lt;!channel&gt;/);
  assert.doesNotMatch(r.page_html, /<script>x/);
  assert.match(r.page_html, /&lt;script&gt;x&lt;\/script&gt;/);
});
