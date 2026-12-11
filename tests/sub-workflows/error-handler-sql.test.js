'use strict';
// SQL tests for SUB · Error Handler (real database, as ecommerce_app, BEGIN ... ROLLBACK: nothing stays).
// Test delivery ids start with "test-p5-".
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop } = require('../module-3/pg-top');

const RECORD = 'code-nodes/sub-error-handler/02-record-and-release.sql';
const SWEEP = 'code-nodes/sub-error-handler/04-sweep-release.sql';

const ticket = (id, status, ref, minutesAgo = 0) => `INSERT INTO processed_events
  (source, event_type, event_id, status, execution_reference, last_received_at)
  VALUES ('shopify', 'checkouts/create', '${id}', '${status}', ${ref === null ? 'NULL' : `'${ref}'`},
          now() - interval '${minutesAgo} minutes');`;
const tickets = (ids) => `SELECT event_id, status, error_message FROM processed_events
  WHERE event_id IN (${ids.map((i) => `'${i}'`).join(',')}) ORDER BY event_id`;
const params = (ref, node = 'Save cart') => ['cart-received', ref, node, 'boom',
  JSON.stringify({ failed_node: node, n8n_workflow_id: 'm4aCartReceived1', execution_reference: ref, is_simulated: true })];

test('record: releases only the crashed run\'s ticket', () => {
  const r = queryFileTop(RECORD, { params: params('9001'),
    setup: ticket('test-p5-a', 'processing', '9001') + ticket('test-p5-b', 'processing', '9002'),
    after: tickets(['test-p5-a', 'test-p5-b']) });
  assert.equal(r.rows[0].events_released, 1);
  assert.deepEqual(r.after, [
    { event_id: 'test-p5-a', status: 'failed', error_message: 'run 9001 crashed at Save cart' },
    { event_id: 'test-p5-b', status: 'processing', error_message: null },
  ]);
});

test('record: never touches a completed ticket', () => {
  const r = queryFileTop(RECORD, { params: params('9003'),
    setup: ticket('test-p5-c', 'completed', '9003'), after: tickets(['test-p5-c']) });
  assert.equal(r.rows[0].events_released, 0);
  assert.equal(r.after[0].status, 'completed');
});

test('record: writes one failed workflow/crashed log row', () => {
  const r = queryFileTop(RECORD, { params: params('9004'),
    after: `SELECT workflow_name, 'ref:' || execution_reference AS execution_reference, event_type, execution_status, error_message,
      details->>'failed_node' AS node FROM automation_logs WHERE execution_reference = '9004'` });
  assert.ok(r.rows[0].log_id > 0);
  assert.deepEqual(r.after, [{ workflow_name: 'cart-received', execution_reference: 'ref:9004', event_type: 'workflow/crashed',
    execution_status: 'failed', error_message: 'boom', node: 'Save cart' }]);
});

test('record: no execution reference (trigger failure) releases nothing but still logs', () => {
  const r = queryFileTop(RECORD, { params: ['order-management', null, null, 'Webhook could not start', '{}'],
    setup: ticket('test-p5-d', 'processing', null), after: tickets(['test-p5-d']) });
  assert.ok(r.rows[0].log_id > 0);
  assert.equal(r.rows[0].events_released, 0);
  assert.equal(r.after[0].status, 'processing');
});

// Inside the rollback every real "processing" row is made fresh first, so real data can't change the counts.
const freshen = `UPDATE processed_events SET last_received_at = now() WHERE status = 'processing';`;

test('sweep: releases only processing tickets older than 20 minutes', () => {
  const r = queryFileTop(SWEEP, {
    setup: freshen + ticket('test-p5-old', 'processing', '1', 25) + ticket('test-p5-new', 'processing', '2', 5)
      + ticket('test-p5-done', 'completed', '3', 25),
    after: tickets(['test-p5-done', 'test-p5-new', 'test-p5-old']) });
  assert.equal(r.rows[0].released, 1);
  assert.deepEqual(r.rows[0].event_types, ['checkouts/create']);
  assert.deepEqual(r.after.map((x) => x.status), ['completed', 'processing', 'failed']);
  assert.equal(r.after[2].error_message, 'released by sweep: stuck in processing over 20 minutes');
});

test('sweep: nothing stuck returns 0 and no types', () => {
  const r = queryFileTop(SWEEP, { setup: freshen });
  assert.equal(r[0].released, 0);
  assert.deepEqual(r[0].event_types, []);
});

test('sweep (fix L1): a stuck ticket from another source is left alone', () => {
  const other = `INSERT INTO processed_events (source, event_type, event_id, status, last_received_at)
    VALUES ('support_form', 'support/message', 'test-p5-other', 'processing', now() - interval '25 minutes');`;
  const r = queryFileTop(SWEEP, { setup: freshen + other, after: tickets(['test-p5-other']) });
  assert.equal(r.rows[0].released, 0);
  assert.equal(r.after[0].status, 'processing');
});
