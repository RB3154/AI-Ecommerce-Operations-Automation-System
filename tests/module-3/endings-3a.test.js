'use strict';
// Tests for code-nodes/module-3a-return-requests/endings/*.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const DIR = 'code-nodes/module-3a-return-requests/endings/';
const REQ = { request_reference: 'test-rr-1', customer_email: 'priya.sharma@example.com', order_number: '#1001', sku: 'FTW-RS-005',
  reason: 'torn', requested_resolution: 'refund', additional_info: '' };
const VERDICT = { request_row_id: 77, category: 'damaged', ai: 'ok', eligibility_status: 'eligible_for_review', rule: 'eligible',
  eligibility_notes: 'x', refund_amount: 2499, needs_approval: true, token_hash: 'h'.repeat(64), expires_at: '2026-12-17T06:00:00.000Z',
  approve_url: 'http://localhost:5679/webhook/refund-decision?token=SECRETTOKEN&action=approve',
  reject_url: 'http://localhost:5679/webhook/refund-decision?token=SECRETTOKEN&action=reject' };
const REPLY = { status: 'received', request_reference: 'test-rr-1', eligibility_status: 'eligible_for_review', message: 'm', simulated: true };
const base = { 'Validate request': { json: { ok: true, errors: [], req: REQ } } };
const run = async (file, input, nodes = {}) => (await runCodeNode(DIR + file, { input: [input], nodes: { ...base, ...nodes }, executionId: '901' }))[0];
const contract = (r) => {
  assert.equal(r.workflow_name, 'return-requests');
  assert.equal(r.event_type, 'return/request');
  assert.equal(r.execution_reference, '901');
  assert.equal(r.event_row_id, null);
  assert.equal(r.event_status, null);
};

test('endings: invalid → rejected 400 with the errors', async () => {
  const r = await run('invalid.js', { ok: false, errors: ['sku is required'], req: REQ });
  contract(r);
  assert.equal(r.outcome, 'rejected');
  assert.equal(r.status_code, 400);
  assert.deepEqual(r.body, { status: 'invalid', errors: ['sku is required'] });
});

test('endings: duplicate (same owner) → skipped 200 with the statuses', async () => {
  const r = await run('duplicate.js', { found: true, same_owner: true, eligibility_status: 'eligible_for_review', approval_status: 'pending', refund_status: 'not_started' });
  contract(r);
  assert.equal(r.outcome, 'skipped');
  assert.equal(r.status_code, 200);
  assert.deepEqual(r.body, { status: 'duplicate', eligibility_status: 'eligible_for_review', approval_status: 'pending', refund_status: 'not_started' });
});

test('endings: duplicate (someone else) → no statuses', async () => {
  const r = await run('duplicate.js', { found: true, same_owner: false, eligibility_status: null, approval_status: null, refund_status: null });
  assert.deepEqual(r.body, { status: 'duplicate', message: 'We already received this request.' });
});

test('endings: duplicate from Save request (race) and open_return', async () => {
  const d = await run('duplicate.js', { request_row_id: null, save_result: 'duplicate' });
  assert.deepEqual(d.body, { status: 'duplicate', message: 'We already received this request.' });
  const o = await run('duplicate.js', { request_row_id: null, save_result: 'open_return' });
  assert.equal(o.outcome, 'skipped');
  assert.equal(o.status_code, 200);
  assert.deepEqual(o.body, { status: 'already_open', message: 'A return for this item is already open.' });
});

test('endings: not-found → rejected 404, same body for both causes', async () => {
  const none = await run('not-found.js', {});
  const noSku = await run('not-found.js', { order_row_id: 5, line: null });
  for (const r of [none, noSku]) {
    contract(r);
    assert.equal(r.outcome, 'rejected');
    assert.equal(r.status_code, 404);
    assert.deepEqual(r.body, { status: 'not_found', message: "We couldn't find that order and product on your account. Please check the order number." });
  }
});

test('endings: db-failure → error 500 with the reason in error_message only', async () => {
  const r = await run('db-failure.js', { error: { message: 'connection refused', description: 'ECONNREFUSED' } });
  contract(r);
  assert.equal(r.outcome, 'error');
  assert.equal(r.status_code, 500);
  assert.match(r.error_message, /connection refused/);
  assert.deepEqual(r.body, { status: 'error', message: 'Something went wrong, please try again.' });
});

const doneNodes = (emailJson, slackJson) => ({
  'Make approval link': { json: VERDICT },
  'Save verdict': { json: { request_row_id: 77, eligibility_status: 'eligible_for_review', approval_status: 'pending' } },
  'Build messages': { json: { reply_body: REPLY } },
  'Send customer email': { json: emailJson },
  'Slack: return request': { json: slackJson },
});

test('endings: done → success 201 with the reply body', async () => {
  const r = await run('done.js', { slack_ok: true, slack_error: null }, doneNodes({ accepted: ['priya'] }, { slack_ok: true, slack_error: null }));
  contract(r);
  assert.equal(r.outcome, 'success');
  assert.equal(r.status_code, 201);
  assert.deepEqual(r.body, REPLY);
  assert.deepEqual(r.details, { request_reference: 'test-rr-1', request_row_id: 77, eligibility_status: 'eligible_for_review',
    rule: 'eligible', ai: 'ok', category: 'damaged', email_sent: true, slack_ok: true, is_simulated: true });
});

test('endings: done → partial when the email or Slack failed', async () => {
  const e = await run('done.js', {}, doneNodes({ error: { message: 'SMTP down' } }, { slack_ok: true }));
  assert.equal(e.outcome, 'partial');
  assert.equal(e.details.email_sent, false);
  assert.match(e.error_message, /email/i);
  const s = await run('done.js', {}, doneNodes({ accepted: ['p'] }, { slack_ok: false, slack_error: 'channel_not_found' }));
  assert.equal(s.outcome, 'partial');
  assert.match(s.error_message, /channel_not_found/);
});

test('endings: done → error when the verdict was not saved', async () => {
  const nodes = doneNodes({ accepted: ['p'] }, { slack_ok: true });
  nodes['Save verdict'] = { json: {} };
  const r = await run('done.js', {}, nodes);
  assert.equal(r.outcome, 'error');
  assert.match(r.error_message, /verdict/i);
});

test('endings: details never contain the token or a URL', async () => {
  const all = [
    await run('done.js', {}, doneNodes({ accepted: ['p'] }, { slack_ok: true })),
    await run('db-failure.js', { error: 'x' }, { 'Make approval link': { json: VERDICT } }),
  ];
  for (const r of all) assert.doesNotMatch(JSON.stringify(r), /SECRETTOKEN|webhook\/refund-decision/);
});
