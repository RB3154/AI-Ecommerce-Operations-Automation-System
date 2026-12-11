'use strict';
// Phase 5 final-review fix: a copy of a delivery whose ticket is still 'processing' must NOT get 200.
// 200 tells Shopify "delivered" and it stops retrying; if the first run died (hard crash), the order is lost
// even after the 20-minute sweep frees the ticket. So the Guard answers 503 "busy, retry later", and copies
// don't move the ticket's clock (last_received_at), so the sweep's 20 minutes are not pushed back.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');
const { queryFileTop } = require('../module-3/pg-top');

const DECIDE = 'code-nodes/sub-shopify-webhook-guard/03-decide-verdict.js';
const CLAIM = 'code-nodes/sub-shopify-webhook-guard/02-claim-webhook-id.sql';

const verify = { signature_ok: true, reason: null, webhook_id: 'wh-busy-1', topic: 'orders/create',
  shop_domain: 'mock-store.myshopify.com', headers: {}, body: { id: 1 } };
const decide = async (claim) => (await runCodeNode(DECIDE, { input: [claim], nodes: { 'Verify Shopify signature': { json: verify } } }))[0];

test('verdict: a copy of a ticket still processing is a duplicate answered 503 (busy, retry later)', async () => {
  const d = await decide({ event_row_id: 9, received_count: 2, prior_status: 'processing' });
  assert.equal(d.verdict, 'duplicate');
  assert.equal(d.http_status, 503);
  assert.equal(d.reason, 'Still being processed (received 2 times): retry later');
});

test('verdict: a copy of a completed ticket is still a duplicate answered 200', async () => {
  const d = await decide({ event_row_id: 9, received_count: 3, prior_status: 'completed' });
  assert.equal(d.verdict, 'duplicate');
  assert.equal(d.http_status, 200);
  assert.equal(d.reason, 'Webhook ID already seen (status: completed, received 3 times)');
});

test('verdict: a retry of a failed ticket is processed with 200', async () => {
  const d = await decide({ event_row_id: 9, received_count: 2, prior_status: 'failed' });
  assert.equal(d.verdict, 'process');
  assert.equal(d.http_status, 200);
});

const existing = (id, status) => `INSERT INTO processed_events (source, event_type, event_id, status, last_received_at)
  VALUES ('shopify', 'orders/create', '${id}', '${status}', now() - interval '15 minutes');`;
const clock = (id) => `SELECT received_count, (last_received_at < now() - interval '10 minutes') AS clock_kept
  FROM processed_events WHERE source = 'shopify' AND event_id = '${id}'`;

test('claim: a copy of a ticket still processing counts it but does not move its clock', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-clock-busy', { sql: 'true' }, '790'],
    setup: existing('test-p5-clock-busy', 'processing'), after: clock('test-p5-clock-busy') });
  assert.deepEqual(r.after, [{ received_count: 2, clock_kept: true }]);
});

test('claim: a copy of a completed ticket still records when it was last received', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-clock-done', { sql: 'true' }, '791'],
    setup: existing('test-p5-clock-done', 'completed'), after: clock('test-p5-clock-done') });
  assert.deepEqual(r.after, [{ received_count: 2, clock_kept: false }]);
});

test('claim: a retry of a failed ticket restarts its clock (a new attempt begins)', () => {
  const r = queryFileTop(CLAIM, { params: ['orders/create', 'test-p5-clock-retry', { sql: 'true' }, '792'],
    setup: existing('test-p5-clock-retry', 'failed'), after: clock('test-p5-clock-retry') });
  assert.deepEqual(r.after, [{ received_count: 2, clock_kept: false }]);
});
