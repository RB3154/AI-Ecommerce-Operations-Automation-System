'use strict';
// Tests for code-nodes/module-3a-return-requests/08-save-verdict.sql (real database, as ecommerce_app, rolled back).
// Params: $1 request_row_id, $2 category ('' -> null), $3 eligibility_status, $4 eligibility_notes,
//         $5 refund_amount ('' -> null), $6 token_hash ('' = no link), $7 expires_at ('' when none)
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop } = require('./pg-top');
const { testOrderSetup, testRequestSetup } = require('./fixtures');

const FILE = 'code-nodes/module-3a-return-requests/08-save-verdict.sql';
const ID = { sql: "(SELECT id FROM return_requests WHERE request_reference = 'test-rr-1')" };
const setup = testOrderSetup() + testRequestSetup({ eligibility: 'pending_verification', approval: 'not_requested', amount: null });
const HASH = 'c'.repeat(64);
const check = `SELECT rr.reason_category, rr.eligibility_status, rr.eligibility_notes, rr.approval_status, rr.refund_amount,
  (SELECT count(*)::int FROM refund_decision_links l WHERE l.return_request_id = rr.id) AS links,
  (SELECT token_hash FROM refund_decision_links l WHERE l.return_request_id = rr.id) AS token_hash
  FROM return_requests rr WHERE rr.request_reference = 'test-rr-1'`;

test('verdict: eligible saves pending and the link', () => {
  const { rows, after } = queryFileTop(FILE, { setup, after: check,
    params: [ID, 'damaged', 'eligible_for_review', 'Ordered 12 days ago.', '2499', HASH, '2026-12-17T06:00:00.000Z'] });
  assert.equal(rows[0].eligibility_status, 'eligible_for_review');
  assert.equal(rows[0].approval_status, 'pending');
  assert.equal(typeof rows[0].request_row_id, 'number');
  assert.deepEqual(after[0], { reason_category: 'damaged', eligibility_status: 'eligible_for_review',
    eligibility_notes: 'Ordered 12 days ago.', approval_status: 'pending', refund_amount: 2499, links: 1, token_hash: HASH });
});

test('verdict: ineligible saves not_requested and no link', () => {
  const { rows, after } = queryFileTop(FILE, { setup, after: check,
    params: [ID, 'damaged', 'ineligible', 'Ordered 41 days ago.', '', '', ''] });
  assert.equal(rows[0].approval_status, 'not_requested');
  assert.equal(after[0].links, 0);
  assert.equal(after[0].refund_amount, null);
});

test('verdict: no AI category is stored as null', () => {
  const { after } = queryFileTop(FILE, { setup, after: check,
    params: [ID, '', 'needs_human_review', 'unsure', '2499', HASH, '2026-12-17T06:00:00.000Z'] });
  assert.equal(after[0].reason_category, null);
  assert.equal(after[0].approval_status, 'pending');
});

test('verdict: only a pending_verification row is updated (a decided request is never reopened)', () => {
  const decided = testOrderSetup() + testRequestSetup({ eligibility: 'eligible_for_review', approval: 'approved' });
  const { rows, after } = queryFileTop(FILE, { setup: decided, after: check,
    params: [ID, 'damaged', 'eligible_for_review', 'again', '2499', HASH, '2026-12-17T06:00:00.000Z'] });
  assert.deepEqual(rows, []);
  assert.equal(after[0].approval_status, 'approved');
  assert.equal(after[0].links, 0);
});
