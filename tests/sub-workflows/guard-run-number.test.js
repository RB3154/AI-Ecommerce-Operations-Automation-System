'use strict';
// Phase 5: the Guard labels each Shopify ticket with the CALLING run's number (execution_reference),
// so SUB · Error Handler can release exactly that ticket when the run crashes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { queryFileTop } = require('../module-3/pg-top');

const ROOT = path.resolve(__dirname, '..', '..');
const ADD = 'code-nodes/sub-shopify-webhook-guard/00-caller-add-run-number.js';
const VERIFY = "code-nodes/sub-shopify-webhook-guard/01-verify-shopify-signature.js";
const CLAIM = 'code-nodes/sub-shopify-webhook-guard/02-claim-webhook-id.sql';

// "Add run number" must keep the binary raw body (the Guard checks the signature on it), so it is run
// here with full items, which the json-only harness does not support.
// The verify node uses require('crypto'), which the harness does not provide either.
async function runWithBinary(relPath, items, executionId, env = {}) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const $input = { first: () => items[0], all: () => items };
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  return new AsyncFunction('$input', '$execution', '$env', 'require', code)($input, { id: executionId }, env, require);
}

test('add run number: keeps json and binary, adds caller_execution_id', async () => {
  const binary = { data: { data: 'eyJpZCI6MX0=', mimeType: 'application/json', fileName: 'body' } };
  const out = await runWithBinary(ADD, [{ json: { headers: { a: 1 }, body: { id: 1 } }, binary }], '777');
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].json, { headers: { a: 1 }, body: { id: 1 }, caller_execution_id: '777' });
  assert.deepEqual(out[0].binary, binary);
});

test('verify: passes caller_execution_id through (also when the delivery is refused)', async () => {
  const [{ json: v }] = await runWithBinary(VERIFY, [{ json: { headers: {}, body: {}, caller_execution_id: '777' } }], 'x');
  assert.equal(v.signature_ok, false);
  assert.equal(v.caller_execution_id, '777');
});

test('verify: no caller_execution_id gives null', async () => {
  const [{ json: v }] = await runWithBinary(VERIFY, [{ json: { headers: {}, body: {} } }], 'x');
  assert.equal(v.caller_execution_id, null);
});

const row = (id) => `SELECT status, 'ref:' || execution_reference AS execution_reference FROM processed_events WHERE source = 'shopify' AND event_id = '${id}'`;
const existing = (id, status, ref) => `INSERT INTO processed_events (source, event_type, event_id, status, execution_reference)
  VALUES ('shopify', 'orders/create', '${id}', '${status}', '${ref}');`;

test('claim: a new ticket stores the run number', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-new', { sql: 'true' }, '777'], after: row('test-p5-new') });
  assert.equal(r.rows[0].prior_status, null);
  assert.deepEqual(r.after, [{ status: 'processing', execution_reference: 'ref:777' }]);
});

test('claim: a retry of a failed ticket stores the NEW run number', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-retry', { sql: 'true' }, '778'],
    setup: existing('test-p5-retry', 'failed', '700'), after: row('test-p5-retry') });
  assert.equal(r.rows[0].prior_status, 'failed');
  assert.deepEqual(r.after, [{ status: 'processing', execution_reference: 'ref:778' }]);
});

test('claim: a duplicate keeps the original run number', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-dup', { sql: 'true' }, '779'],
    setup: existing('test-p5-dup', 'completed', '700'), after: row('test-p5-dup') });
  assert.equal(r.rows[0].prior_status, 'completed');
  assert.deepEqual(r.after, [{ status: 'completed', execution_reference: 'ref:700' }]);
});

test('claim: a duplicate of a ticket still processing keeps its run number', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-busy', { sql: 'true' }, '780'],
    setup: existing('test-p5-busy', 'processing', '701'), after: row('test-p5-busy') });
  assert.deepEqual(r.after, [{ status: 'processing', execution_reference: 'ref:701' }]);
});
