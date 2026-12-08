'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/10-escalation.js (holding reply + Slack text)
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-2b-ai-customer-support/10-escalation.js';
const msg = { message_id: 'msg-2001', session_id: 'sess-01', customer_email: 'priya.sharma@example.com',
  message: 'I want to talk to a real person please.', channel: 'webhook' };
const nodes = (m = msg) => ({
  'Validate message': { json: { ok: true, errors: [], msg: m } },
  'Save message': { json: { conversation_id: 57, is_new: true } },
  'Get customer context': { json: { customer_id: 1, customer_name: 'Priya Sharma', history: [] } },
});
const run = async (input, m) => (await runCodeNode(FILE, { input: [input], nodes: nodes(m) }))[0];

test('escalation: the holding reply is fixed text with no numbers or promises', async () => {
  const out = await run({ route: 'escalate', reason: 'human_requested', form: null });
  assert.equal(out.reason, 'human_requested');
  assert.match(out.reply, /team/i);
  assert.ok(!/\d/.test(out.reply), 'holding reply must not contain digits');
  assert.ok(!/refund|discount|compensat/i.test(out.reply));
});

test('escalation: the Slack text names the conversation, customer, reason and message', async () => {
  const { slack_text: s } = await run({ route: 'escalate', reason: 'human_requested', form: null });
  assert.match(s, /57/);
  assert.match(s, /Priya Sharma/);
  assert.match(s, /priya\.sharma@example\.com/);
  assert.match(s, /human_requested/);
  assert.match(s, /I want to talk to a real person please\./);
});

test('escalation: a reason from the reply check (escalate_reason) is used too', async () => {
  const out = await run({ ok: false, escalate_reason: 'reply_check_failed: unknown number: 45' });
  assert.equal(out.reason, 'reply_check_failed: unknown number: 45');
  assert.match(out.slack_text, /reply_check_failed: unknown number: 45/);
});

test('escalation: no reason at all falls back to ai_unavailable (e.g. the AI agent errored)', async () => {
  const out = await run({ error: 'Agent stopped' });
  assert.equal(out.reason, 'ai_unavailable');
});

test('escalation: a long message is cut to 300 characters in Slack', async () => {
  const long = 'x'.repeat(400);
  const { slack_text: s } = await run({ reason: 'low_confidence' }, { ...msg, message: long });
  assert.ok(s.includes('x'.repeat(300) + '…'));
  assert.ok(!s.includes('x'.repeat(301)));
});

test('escalation: Slack control text in the message is neutralised (no @channel pings, no fake links)', async () => {
  const { slack_text: s } = await run({ reason: 'customer_upset' },
    { ...msg, message: 'Help <!channel> see <https://evil.example|your order> & more' });
  assert.ok(!s.includes('<!channel>'));
  assert.ok(!s.includes('<https://evil.example'));
  assert.match(s, /&lt;!channel&gt;/);
  assert.match(s, /&amp; more/);
});

test('escalation: a guest is shown as a guest', async () => {
  const n = nodes();
  n['Get customer context'] = { json: { customer_id: null, customer_name: null, history: [] } };
  const [out] = await runCodeNode(FILE, { input: [{ reason: 'low_confidence' }], nodes: n });
  assert.match(out.slack_text, /guest/i);
});
