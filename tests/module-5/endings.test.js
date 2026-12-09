'use strict';
// Tests for code-nodes/module-5-product-recommendations/endings/*.js: each gives SUB · Finish run the right
// outcome, and the webhook reply the right status code and body.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-5-product-recommendations/endings/';
const req = { request_id: 'req-5001', session_id: 'sess-51', customer_email: '', message: 'shoes', form: { category: null, budget_max: null } };
const base = {
  'Validate request': { json: { ok: true, errors: [], req } },
  'Save request': { json: { request_row_id: 42, is_new: true, previous_reply: null, previous_status: null } },
  'Clean preferences': { json: { prefs: {}, extraction: 'ok', problems: [] } },
};
const run = async (file, input, nodes = {}) => (await runCodeNode(DIR + file, { input: [input], nodes: { ...base, ...nodes } }))[0];
const contract = (out) => {
  assert.equal(out.workflow_name, 'product-recommendations');
  assert.equal(out.event_type, 'recommendation/request');
  assert.equal(out.execution_reference, 'test-exec');
  assert.equal(out.event_row_id, null);
  assert.equal(out.event_status, null);
};
const BODY = { status: 'answered', message: 'Here you go.', recommendations: [{ title: 'Stride Lite Running Shoes' }], out_of_stock_note: null, simulated: true };
const built = (o = {}) => ({ 'Build reply': { json: { body: BODY, ranking: 'ok', problems: [], ...o } },
  'Check picks': { json: { result: 'answered' } } });

test('endings: invalid → rejected, 400 with the errors', async () => {
  const out = await run('invalid.js', {}, { 'Validate request': { json: { ok: false, errors: ['message is required'], req: { ...req, message: '' } } } });
  contract(out);
  assert.equal(out.outcome, 'rejected');
  assert.equal(out.status_code, 400);
  assert.deepEqual(out.body, { status: 'invalid', errors: ['message is required'] });
});

test('endings: duplicate with a stored reply (same owner) → skipped, 200, the stored reply', async () => {
  const out = await run('duplicate.js', {}, { 'Save request': { json: { request_row_id: 42, is_new: false, previous_reply: BODY, previous_status: 'answered' } } });
  contract(out);
  assert.equal(out.outcome, 'skipped');
  assert.equal(out.status_code, 200);
  assert.deepEqual(out.body, { status: 'duplicate', previous_status: 'answered', reply: BODY });
});

test('endings: duplicate from someone else (no stored reply given) → a plain message only', async () => {
  const out = await run('duplicate.js', {}, { 'Save request': { json: { request_row_id: 42, is_new: false, previous_reply: null, previous_status: null } } });
  assert.deepEqual(out.body, { status: 'duplicate', message: 'We already received this request.' });
});

test('endings: save failed → error, 500, generic message, the reason only in the log', async () => {
  const out = await run('save-failed.js', { error: { message: 'connection refused', description: 'db down' } });
  contract(out);
  assert.equal(out.outcome, 'error');
  assert.equal(out.status_code, 500);
  assert.deepEqual(out.body, { status: 'error', message: 'Something went wrong, please try again.' });
  assert.equal(out.error_message, 'Saving the recommendation request failed: connection refused: db down');
});

test('endings: lookup failed → error, 500, generic message', async () => {
  const out = await run('lookup-failed.js', { error: 'permission denied for table products' });
  contract(out);
  assert.equal(out.outcome, 'error');
  assert.equal(out.status_code, 500);
  assert.equal(out.error_message, 'Looking up the customer or products failed: permission denied for table products');
  assert.equal(out.details.request_row_id, 42);
});

test('endings: no match saved → success, 200, the no-match body', async () => {
  const nm = { status: 'no_match', message: "We don't sell laptop.", recommendations: [], out_of_stock_note: null, simulated: true };
  const out = await run('no-match.js', { request_row_id: 42, status: 'no_match' }, { 'Build no-match reply': { json: nm } });
  contract(out);
  assert.equal(out.outcome, 'success');
  assert.equal(out.status_code, 200);
  assert.deepEqual(out.body, nm);
  assert.equal(out.details.result, 'no_match');
  assert.equal(out.details.is_simulated, true);
});

test('endings: no match not saved → error, but the customer still gets the reply', async () => {
  const nm = { status: 'no_match', message: 'x', recommendations: [], out_of_stock_note: null, simulated: true };
  const out = await run('no-match.js', { error: 'deadlock detected' }, { 'Build no-match reply': { json: nm } });
  assert.equal(out.outcome, 'error');
  assert.equal(out.status_code, 200);
  assert.deepEqual(out.body, nm);
  assert.match(out.error_message, /^Reply sent but not saved: deadlock detected/);
});

test('endings: answered → success, 200, recommended titles in the log', async () => {
  const out = await run('answered.js', { request_row_id: 42, status: 'answered' }, built());
  contract(out);
  assert.equal(out.outcome, 'success');
  assert.equal(out.status_code, 200);
  assert.deepEqual(out.body, BODY);
  assert.deepEqual(out.details.recommended, ['Stride Lite Running Shoes']);
  assert.equal(out.error_message, null);
});

test('endings: fallback and degraded are partial', async () => {
  const fb = await run('answered.js', { request_row_id: 42, status: 'fallback' },
    { ...built({ body: { ...BODY, status: 'fallback' }, problems: ['ai_failed'] }), 'Check picks': { json: { result: 'fallback' } } });
  assert.equal(fb.outcome, 'partial');
  assert.equal(fb.error_message, 'AI picks not used, fallback sent: ai_failed');
  const dg = await run('answered.js', { request_row_id: 42, status: 'answered' }, built({ ranking: 'degraded', problems: ['ranking_degraded'] }));
  assert.equal(dg.outcome, 'partial');
  assert.equal(dg.error_message, 'Ranking by meaning unavailable (Ollama or Qdrant): database order used');
});

test('endings: answered but not saved → error, the customer still gets the reply', async () => {
  const out = await run('answered.js', { message: 'Connection lost' }, built());
  assert.equal(out.outcome, 'error');
  assert.equal(out.status_code, 200);
  assert.deepEqual(out.body, BODY);
});
