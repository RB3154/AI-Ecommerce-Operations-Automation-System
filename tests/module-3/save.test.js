'use strict';
// Tests for code-nodes/module-3a-return-requests/04-save-request.sql (real database, as ecommerce_app, rolled back).
// Params: $1 request_reference, $2 order_row_id, $3 customer_row_id, $4 product_row_id, $5 reason,
//         $6 requested_resolution, $7 additional_info ('' -> null)
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop: queryFile } = require('./pg-top');
const { testOrderSetup, testRequestSetup } = require('./fixtures');

const FILE = 'code-nodes/module-3a-return-requests/04-save-request.sql';
const ORDER = { sql: "(SELECT id FROM orders WHERE order_number = '#T6001')" };
const CUSTOMER = { sql: "(SELECT customer_id FROM orders WHERE order_number = '#T6001')" };
const PRODUCT = { sql: "(SELECT id FROM products WHERE sku = 'FTW-RS-005')" };
const params = (ref, info = '') => [ref, ORDER, CUSTOMER, PRODUCT, 'The sole arrived torn', 'refund', info];
const rowsFor = (ref) => `SELECT count(*)::int AS n, max(eligibility_status) AS eligibility_status, max(approval_status) AS approval_status,
  max(refund_status) AS refund_status, max(additional_info) AS additional_info, max(return_reason) AS return_reason
  FROM return_requests WHERE request_reference = '${ref}'`;

test('save: a new request is stored as pending_verification, not_requested, not_started', () => {
  const { rows, after } = queryFile(FILE, { params: params('test-rr-new'), setup: testOrderSetup(), after: rowsFor('test-rr-new') });
  assert.equal(rows[0].save_result, 'new');
  assert.equal(typeof rows[0].request_row_id, 'number');
  assert.deepEqual(after[0], { n: 1, eligibility_status: 'pending_verification', approval_status: 'not_requested',
    refund_status: 'not_started', additional_info: null, return_reason: 'The sole arrived torn' });
});

test('save: additional_info is stored when given', () => {
  const { after } = queryFile(FILE, { params: params('test-rr-info', 'photo sent'), setup: testOrderSetup(), after: rowsFor('test-rr-info') });
  assert.equal(after[0].additional_info, 'photo sent');
});

test('save: same reference again is a duplicate, still 1 row', () => {
  const { rows, after } = queryFile(FILE, { params: params('test-rr-1'),
    setup: testOrderSetup() + testRequestSetup({ ref: 'test-rr-1' }), after: rowsFor('test-rr-1') });
  assert.deepEqual(rows[0], { request_row_id: null, save_result: 'duplicate' });
  assert.equal(after[0].n, 1);
});

test('save: another reference for the same open item is open_return', () => {
  const { rows, after } = queryFile(FILE, { params: params('test-rr-2'),
    setup: testOrderSetup() + testRequestSetup({ ref: 'test-rr-1' }), after: rowsFor('test-rr-2') });
  assert.deepEqual(rows[0], { request_row_id: null, save_result: 'open_return' });
  assert.equal(after[0].n, 0);
});

test('save: after the first is rejected, a new request for the same item is new', () => {
  const rows = queryFile(FILE, { params: params('test-rr-2'),
    setup: testOrderSetup() + testRequestSetup({ ref: 'test-rr-1', approval: 'rejected' }) });
  assert.equal(rows[0].save_result, 'new');
});
