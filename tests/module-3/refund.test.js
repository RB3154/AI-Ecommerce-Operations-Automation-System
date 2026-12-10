'use strict';
// Tests for code-nodes/module-3b-refund-decision/06-start-refund.sql, 07-simulate-refund.js, 08-save-refund-result.sql
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop } = require('./pg-top');
const { runCodeNode } = require('./harness');
const { LINES, testOrderSetup, testRequestSetup } = require('./fixtures');

const D = 'code-nodes/module-3b-refund-decision/';
const ID = { sql: "(SELECT id FROM return_requests WHERE request_reference = 'test-rr-1')" };
const status = `SELECT rr.refund_status, rr.refund_reference, rr.is_simulated, o.payment_status
  FROM return_requests rr JOIN orders o ON o.id = rr.order_id WHERE rr.request_reference = 'test-rr-1'`;

// ---------- 06-start-refund.sql
test('refund: start moves not_started → processing once', () => {
  const approved = testOrderSetup() + testRequestSetup({ approval: 'approved' });
  const { rows, after } = queryFileTop(D + '06-start-refund.sql', { setup: approved, params: [ID], after: status });
  assert.deepEqual(rows, [{ started: true, refund_amount: 2499 }]);
  assert.equal(after[0].refund_status, 'processing');
  const again = queryFileTop(D + '06-start-refund.sql', { setup: testOrderSetup() + testRequestSetup({ approval: 'approved', refund: 'processing' }), params: [ID] });
  assert.deepEqual(again, [{ started: false, refund_amount: null }]);
});

test('refund: rejected, still pending, or exchange → started false', () => {
  for (const req of [{ approval: 'rejected' }, { approval: 'pending' }, { approval: 'approved', resolution: 'exchange', amount: null }]) {
    const rows = queryFileTop(D + '06-start-refund.sql', { setup: testOrderSetup() + testRequestSetup(req), params: [ID] });
    assert.equal(rows[0].started, false, JSON.stringify(req));
  }
});

// ---------- 07-simulate-refund.js
test('refund: reference format SIM-<id>-<8 hex>', async () => {
  const [r] = await runCodeNode(D + '07-simulate-refund.js', { input: [{ started: true, refund_amount: 2499 }],
    nodes: { 'Record decision': { json: { request_row_id: 77, refund_amount: 2499 } } } });
  assert.match(r.refund_reference, /^SIM-77-[0-9a-f]{8}$/);
  assert.equal(r.refund_status, 'simulated');
  assert.equal(r.amount, 2499);
});

// ---------- 08-save-refund-result.sql
const SAVE = D + '08-save-refund-result.sql';
test('refund: simulated result saved and read back; a 1-line order becomes refunded', () => {
  const setup = testOrderSetup() + testRequestSetup({ approval: 'approved', refund: 'processing' });
  const { rows, after } = queryFileTop(SAVE, { setup, params: [ID, 'SIM-1-abcdef12', 'simulated'], after: status });
  assert.equal(rows[0].refund_status, 'simulated');
  assert.equal(rows[0].refund_reference, 'SIM-1-abcdef12');
  assert.equal(rows[0].order_payment_status, 'refunded');
  assert.deepEqual(after[0], { refund_status: 'simulated', refund_reference: 'SIM-1-abcdef12', is_simulated: true, payment_status: 'refunded' });
});

test('refund: part of a 2-line order makes it partially_refunded', () => {
  const setup = testOrderSetup({ lines: [LINES.sneakers, LINES.socks2] })
    + testRequestSetup({ sku: 'ACC-SK-015', approval: 'approved', refund: 'processing', amount: 898 });
  const rows = queryFileTop(SAVE, { setup, params: [ID, 'SIM-1-abcdef12', 'simulated'] });
  assert.equal(rows[0].order_payment_status, 'partially_refunded');
});

test('refund: failed result is saved without touching the order', () => {
  const setup = testOrderSetup() + testRequestSetup({ approval: 'approved', refund: 'processing' });
  const { rows, after } = queryFileTop(SAVE, { setup, params: [ID, '', 'failed'], after: status });
  assert.equal(rows[0].refund_status, 'failed');
  assert.equal(after[0].refund_reference, null);
  assert.equal(after[0].payment_status, 'paid');
});

test('refund: only a processing request can be saved', () => {
  const setup = testOrderSetup() + testRequestSetup({ approval: 'approved', refund: 'simulated' });
  const rows = queryFileTop(SAVE, { setup, params: [ID, 'SIM-1-00000000', 'simulated'] });
  assert.deepEqual(rows, []);
});
