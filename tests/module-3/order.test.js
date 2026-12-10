'use strict';
// Tests for code-nodes/module-3a-return-requests/03-get-order.sql and 02-check-duplicate.sql
// (real database, as ecommerce_app, rolled back).
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('../module-2/pg');
const { testOrderSetup, testRequestSetup } = require('./fixtures');

const GET_ORDER = 'code-nodes/module-3a-return-requests/03-get-order.sql';
const DUP = 'code-nodes/module-3a-return-requests/02-check-duplicate.sql';
const PRIYA = 'priya.sharma@example.com';

test("get-order: Priya's #1001 with FTW-RS-005 returns the line (qty 1, price 2499) and window 30", () => {
  const rows = queryFile(GET_ORDER, { params: ['#1001', PRIYA, 'FTW-RS-005'] });
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.deepEqual(r.line, { product_id: 8000000005, sku: 'FTW-RS-005', title: 'Stride Lite Running Shoes', quantity: 1, price: 2499 });
  assert.equal(r.return_window_days, 30);
  assert.deepEqual(r.returns_settings, { link_expiry_days: 7, decision_base_url: 'http://localhost:5679' });
  assert.equal(r.customer_first_name, 'Priya');
  assert.equal(r.payment_status, 'paid');
  assert.equal(r.fulfillment_status, 'fulfilled');
  assert.equal(typeof r.product_row_id, 'number');
});

test("get-order: other customer's order returns no row", () => {
  assert.deepEqual(queryFile(GET_ORDER, { params: ['#1001', 'arjun.mehta@example.com', 'FTW-RS-005'] }), []);
});

test('get-order: unknown order returns no row', () => {
  assert.deepEqual(queryFile(GET_ORDER, { params: ['#T6999', PRIYA, 'FTW-RS-005'] }), []);
});

test('get-order: SKU not in the order gives line null', () => {
  const rows = queryFile(GET_ORDER, { params: ['#1001', PRIYA, 'AUD-EB-002'] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].line, null);
  assert.equal(rows[0].product_row_id, null);
});

test('get-order: returns no address, phone or full name', () => {
  const r = queryFile(GET_ORDER, { params: ['#1001', PRIYA, 'FTW-RS-005'] })[0];
  assert.deepEqual(Object.keys(r).sort(), ['currency', 'customer_email', 'customer_first_name', 'customer_row_id', 'fulfillment_status',
    'line', 'order_created_at', 'order_number', 'order_row_id', 'payment_status', 'product_row_id', 'return_window_days',
    'returns_settings'].sort());
});

test('get-order: email match ignores case', () => {
  assert.equal(queryFile(GET_ORDER, { params: ['#1001', 'PRIYA.SHARMA@example.com', 'FTW-RS-005'] }).length, 1);
});

test('get-order: a test order with two lines finds the second', () => {
  const { LINES } = require('./fixtures');
  const rows = queryFile(GET_ORDER, { params: ['#T6001', PRIYA, 'ACC-SK-015'],
    setup: testOrderSetup({ lines: [LINES.sneakers, LINES.socks2] }) });
  assert.equal(rows[0].line.quantity, 2);
  assert.equal(rows[0].line.price, 449);
});

const dupSetup = testOrderSetup() + testRequestSetup({ ref: 'test-rr-dup' });

test('duplicate-check: same email → found, same owner, statuses', () => {
  const r = queryFile(DUP, { params: ['test-rr-dup', PRIYA], setup: dupSetup })[0];
  assert.deepEqual(r, { found: true, same_owner: true, eligibility_status: 'eligible_for_review', approval_status: 'pending', refund_status: 'not_started' });
});

test('duplicate-check: other email → found, not same owner, no statuses', () => {
  const r = queryFile(DUP, { params: ['test-rr-dup', 'arjun.mehta@example.com'], setup: dupSetup })[0];
  assert.deepEqual(r, { found: true, same_owner: false, eligibility_status: null, approval_status: null, refund_status: null });
});

test('duplicate-check: unknown reference → not found', () => {
  const rows = queryFile(DUP, { params: ['test-rr-none', PRIYA] });
  assert.deepEqual(rows, [{ found: false, same_owner: false, eligibility_status: null, approval_status: null, refund_status: null }]);
});
