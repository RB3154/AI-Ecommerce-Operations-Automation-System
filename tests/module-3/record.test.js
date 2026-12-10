'use strict';
// Tests for code-nodes/module-3b-refund-decision/05-record-decision.sql (real database, as ecommerce_app, rolled back).
// Params: $1 token_hash, $2 decision, $3 decided_by, $4 notes ('' -> null)
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop } = require('./pg-top');
const { testOrderSetup, testRequestSetup, testLinkSetup } = require('./fixtures');

const FILE = 'code-nodes/module-3b-refund-decision/05-record-decision.sql';
const HASH = 'e'.repeat(64);
const setup = (link = {}, req = {}) => testOrderSetup() + testRequestSetup(req) + testLinkSetup({ hash: HASH, ...link });
const state = `SELECT rr.approval_status, (l.used_at IS NOT NULL) AS link_used,
  (SELECT count(*)::int FROM refund_approvals a WHERE a.return_request_id = rr.id) AS approvals,
  (SELECT approved_amount FROM refund_approvals a WHERE a.return_request_id = rr.id) AS approved_amount,
  (SELECT decided_by FROM refund_approvals a WHERE a.return_request_id = rr.id) AS decided_by,
  (SELECT notes FROM refund_approvals a WHERE a.return_request_id = rr.id) AS notes
  FROM return_requests rr JOIN refund_decision_links l ON l.return_request_id = rr.id WHERE rr.request_reference = 'test-rr-1'`;

test('record: approve inserts one approval with the stored amount and marks the link used', () => {
  const { rows, after } = queryFileTop(FILE, { setup: setup(), after: state, params: [HASH, 'approved', 'Asha', ''] });
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.recorded, true);
  assert.equal(r.decision, 'approved');
  assert.equal(r.requested_resolution, 'refund');
  assert.equal(r.refund_amount, 2499);
  assert.equal(r.customer_email, 'priya.sharma@example.com');
  assert.equal(r.customer_first_name, 'Priya');
  assert.equal(r.order_number, '#T6001');
  assert.equal(r.product_title, 'Stride Lite Running Shoes');
  assert.equal(r.currency, 'INR');
  assert.equal(typeof r.request_row_id, 'number');
  assert.deepEqual(after[0], { approval_status: 'approved', link_used: true, approvals: 1, approved_amount: 2499, decided_by: 'Asha', notes: null });
});

test('record: reject stores the reason and no amount', () => {
  const { after } = queryFileTop(FILE, { setup: setup(), after: state, params: [HASH, 'rejected', 'Asha', 'Worn outdoors'] });
  assert.deepEqual(after[0], { approval_status: 'rejected', link_used: true, approvals: 1, approved_amount: null, decided_by: 'Asha', notes: 'Worn outdoors' });
});

test('record: second decision on the same link records nothing', () => {
  // the first decision is part of the setup: link used, request approved, one approval row
  const first = setup({ used: true }, { approval: 'approved' }) + `INSERT INTO refund_approvals (return_request_id, decision, decided_by, approved_amount)
    SELECT id, 'approved', 'Asha', 2499 FROM return_requests WHERE request_reference = 'test-rr-1';`;
  const { rows, after } = queryFileTop(FILE, { setup: first, after: state, params: [HASH, 'rejected', 'Ravi', 'changed my mind'] });
  assert.equal(rows[0].recorded, false);
  assert.deepEqual(after[0], { approval_status: 'approved', link_used: true, approvals: 1, approved_amount: 2499, decided_by: 'Asha', notes: null });
});

test('record: expired link records nothing', () => {
  const { rows, after } = queryFileTop(FILE, { setup: setup({ expiresIn: "interval '-1 minute'" }), after: state, params: [HASH, 'approved', 'Asha', ''] });
  assert.equal(rows[0].recorded, false);
  assert.equal(after[0].approvals, 0);
  assert.equal(after[0].approval_status, 'pending');
});

test('record: unknown hash records nothing and still returns one row', () => {
  const { rows } = queryFileTop(FILE, { setup: setup(), after: state, params: ['f'.repeat(64), 'approved', 'Asha', ''] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].recorded, false);
  assert.equal(rows[0].request_row_id, null);
});

test('record: exchange approval stores approved_amount 0', () => {
  const { after } = queryFileTop(FILE, { setup: setup({}, { resolution: 'exchange', amount: null }), after: state, params: [HASH, 'approved', 'Asha', ''] });
  assert.equal(after[0].approved_amount, 0);
});
