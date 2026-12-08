'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/05-decide-route.js (the decision-maker: code, not the AI)
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-2b-ai-customer-support/05-decide-route.js';
const form = {
  intent: 'order_inquiry', confidence: 0.92, order_number: '1005',
  wants_human: false, upset: false, needs_business_decision: false,
};
// The Basic LLM Chain with a Structured Output Parser returns { output: {...form} }
const decide = async (f, env = { AI_PROVIDER: 'groq' }) =>
  (await runCodeNode(FILE, { input: [f === undefined ? { output: form } : f], env }))[0];
const withForm = (changes) => decide({ output: { ...form, ...changes } });

test('route: a plain order question is answered, form passed on', async () => {
  const out = await decide();
  assert.deepEqual(out, { route: 'answer', reason: null, form });
});

test('route: asking for a person → escalate human_requested', async () => {
  assert.equal((await withForm({ wants_human: true })).reason, 'human_requested');
});

test('route: an upset customer → escalate customer_upset', async () => {
  assert.equal((await withForm({ upset: true })).reason, 'customer_upset');
});

test('route: a complaint → escalate complaint', async () => {
  assert.equal((await withForm({ intent: 'complaint' })).reason, 'complaint');
});

test('route: a request for a refund/discount/exception decision → escalate business_decision', async () => {
  const out = await withForm({ intent: 'refund_inquiry', needs_business_decision: true });
  assert.equal(out.route, 'escalate');
  assert.equal(out.reason, 'business_decision');
});

test('route: confidence 0.59 → low_confidence; 0.6 → answer', async () => {
  assert.equal((await withForm({ confidence: 0.59 })).reason, 'low_confidence');
  const ok = await withForm({ confidence: 0.6 });
  assert.equal(ok.route, 'answer');
});

test('route: several reasons → the first in the fixed order wins', async () => {
  const out = await withForm({ intent: 'complaint', upset: true, wants_human: true, confidence: 0.3 });
  assert.equal(out.reason, 'human_requested');
  assert.equal((await withForm({ intent: 'complaint', upset: true })).reason, 'customer_upset');
});

test('route: the classifier failed (error item) → escalate ai_unavailable, no form', async () => {
  const out = await decide({ error: 'Groq API error: 503 Service Unavailable' });
  assert.deepEqual(out, { route: 'escalate', reason: 'ai_unavailable', form: null });
});

test('route: a broken form (unknown intent or confidence out of range) is treated like a failed classifier', async () => {
  assert.equal((await withForm({ intent: 'pizza_order' })).reason, 'ai_unavailable');
  assert.equal((await withForm({ confidence: 7 })).reason, 'ai_unavailable');
  assert.equal((await decide({ output: 'not an object' })).reason, 'ai_unavailable');
});

test('route: AI switched off (AI_PROVIDER=none) → escalate ai_disabled, whatever came in', async () => {
  // with AI off, "AI turned on?" sends the customer-context row straight here
  const out = await decide({ customer_id: 4, customer_name: 'Kavya Reddy', history: [] }, { AI_PROVIDER: 'none' });
  assert.deepEqual(out, { route: 'escalate', reason: 'ai_disabled', form: null });
});

test('route: a confidence sent as text ("0.8") is read as a number', async () => {
  const out = await withForm({ confidence: '0.8' });
  assert.equal(out.route, 'answer');
  assert.equal(out.form.confidence, 0.8);
});

test('route: order_number is kept only as digits (a "#1005" becomes "1005", junk becomes null)', async () => {
  assert.equal((await withForm({ order_number: '#1005' })).form.order_number, '1005');
  assert.equal((await withForm({ order_number: 'abc' })).form.order_number, null);
});
