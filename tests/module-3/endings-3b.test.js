'use strict';
// Tests for code-nodes/module-3b-refund-decision/endings/*.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const DIR = 'code-nodes/module-3b-refund-decision/endings/';
const TOKEN = 'T'.repeat(43);
const CHECK = { ok: true, action: 'approve', token: TOKEN, token_hash: 'h'.repeat(64) };
const PAGE = { html: '<html>page</html>', valid: true };
const VAL = { ok: true, errors: [], decision: 'approved', decided_by: 'Asha', notes: '', token_hash: 'h'.repeat(64) };
const REC = { recorded: true, request_row_id: 77, request_reference: 'test-rr-1', decision: 'approved', requested_resolution: 'refund', refund_amount: 2499 };
const MSG = { verified: true, email: { to: 'p@example.com', subject: 's', text: 't' }, slack_text: 'x', page_html: '<html>result</html>' };
const SAVED = { request_row_id: 77, refund_status: 'simulated', refund_reference: 'SIM-77-abcdef12', order_payment_status: 'refunded' };

const run = async (file, input, nodes) => (await runCodeNode(DIR + file, { input: [input], nodes, executionId: '902' }))[0];
const contract = (r, eventType) => {
  assert.equal(r.workflow_name, 'refund-decision');
  assert.equal(r.event_type, eventType);
  assert.equal(r.execution_reference, '902');
  assert.equal(r.event_row_id, null);
  assert.equal(r.event_status, null);
  assert.equal(typeof r.body, 'string');
  assert.doesNotMatch(JSON.stringify(r), new RegExp(TOKEN));
};
const getNodes = { 'Check link': { json: CHECK }, 'Build page': { json: PAGE } };
const postNodes = (extra = {}) => ({ 'Validate decision': { json: VAL }, 'Record decision': { json: REC }, ...extra });

test('endings: page-shown → success 200, refund/page, the page as body', async () => {
  const r = await run('page-shown.js', PAGE, getNodes);
  contract(r, 'refund/page');
  assert.equal(r.outcome, 'success');
  assert.equal(r.status_code, 200);
  assert.equal(r.body, PAGE.html);
});

test('endings: invalid-link → rejected 410', async () => {
  const r = await run('invalid-link.js', { html: '<html>no</html>', valid: false }, { 'Check link': { json: { ...CHECK, ok: false, token: '' } }, 'Build page': { json: { html: '<html>no</html>', valid: false } } });
  contract(r, 'refund/page');
  assert.equal(r.outcome, 'rejected');
  assert.equal(r.status_code, 410);
});

test('endings: invalid-form → rejected 400, page lists the escaped errors', async () => {
  const r = await run('invalid-form.js', { ...VAL, ok: false, errors: ['Your name is required', '<b>x'] }, { 'Validate decision': { json: { ...VAL, ok: false, errors: ['Your name is required', '<b>x'] } } });
  contract(r, 'refund/decision');
  assert.equal(r.outcome, 'rejected');
  assert.equal(r.status_code, 400);
  assert.match(r.body, /Your name is required/);
  assert.match(r.body, /&lt;b&gt;x/);
});

test('endings: already-decided → skipped 409', async () => {
  const r = await run('already-decided.js', { ...REC, recorded: false }, postNodes({ 'Record decision': { json: { ...REC, recorded: false } } }));
  contract(r, 'refund/decision');
  assert.equal(r.outcome, 'skipped');
  assert.equal(r.status_code, 409);
  assert.match(r.body, /This request was already decided\./);
});

test('endings: decided → success 200 with the result page; details', async () => {
  const r = await run('decided.js', { slack_ok: true }, postNodes({ 'Build messages': { json: MSG }, 'Send customer email': { json: { accepted: ['p'] } },
    'Slack: decision': { json: { slack_ok: true, slack_error: null } }, 'Save refund result': { json: SAVED } }));
  contract(r, 'refund/decision');
  assert.equal(r.outcome, 'success');
  assert.equal(r.status_code, 200);
  assert.equal(r.body, MSG.page_html);
  assert.deepEqual(r.details, { request_row_id: 77, request_reference: 'test-rr-1', decision: 'approved', decided_by: 'Asha',
    refund_status: 'simulated', refund_reference: 'SIM-77-abcdef12', email_sent: true, slack_ok: true, is_simulated: true });
});

test('endings: decided without a refund (rejected) has no refund fields', async () => {
  const r = await run('decided.js', {}, postNodes({ 'Record decision': { json: { ...REC, decision: 'rejected' } }, 'Build messages': { json: MSG },
    'Send customer email': { json: { accepted: ['p'] } }, 'Slack: decision': { json: { slack_ok: true } } }));
  assert.equal(r.details.refund_status, null);
  assert.equal(r.details.refund_reference, null);
});

test('endings: decided → partial when the email or Slack failed', async () => {
  const r = await run('decided.js', {}, postNodes({ 'Build messages': { json: MSG }, 'Send customer email': { json: { error: { message: 'SMTP down' } } },
    'Slack: decision': { json: { slack_ok: false, slack_error: 'rate_limited' } }, 'Save refund result': { json: SAVED } }));
  assert.equal(r.outcome, 'partial');
  assert.match(r.error_message, /SMTP down/);
  assert.match(r.error_message, /rate_limited/);
});

test('endings: refund-failed → error 500, the decision stays recorded', async () => {
  const r = await run('refund-failed.js', { error: { message: 'deadlock detected' } }, postNodes());
  contract(r, 'refund/decision');
  assert.equal(r.outcome, 'error');
  assert.equal(r.status_code, 500);
  assert.match(r.error_message, /deadlock detected/);
  assert.match(r.body, /The decision was saved, but the simulated refund failed\. The team has been alerted\./);
});

test('endings: live-mode → error 501', async () => {
  const r = await run('live-mode.js', REC, postNodes());
  contract(r, 'refund/decision');
  assert.equal(r.outcome, 'error');
  assert.equal(r.status_code, 501);
  assert.match(r.body, /Live refunds are not built yet\./);
});

test('endings: db-failure → error 500, event_type follows the trigger', async () => {
  const post = await run('db-failure.js', { error: 'connection refused' }, postNodes());
  contract(post, 'refund/decision');
  assert.equal(post.status_code, 500);
  assert.match(post.error_message, /connection refused/);
  const get = await run('db-failure.js', { error: 'connection refused' }, { ...getNodes, 'Validate decision': { json: {}, isExecuted: false } });
  contract(get, 'refund/page');
});
