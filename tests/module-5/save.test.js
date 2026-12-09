'use strict';
// Tests for code-nodes/module-5-product-recommendations/02-save-request.sql (real database, as ecommerce_app,
// rolled back). Params: $1 request_id, $2 session_id, $3 customer_email ('' = guest), $4 message, $5 form_fields.
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('../module-2/pg');

const FILE = 'code-nodes/module-5-product-recommendations/02-save-request.sql';
const VIKRAM = "(SELECT id FROM customers WHERE lower(email) = 'vikram.singh@example.com')";
const REPLY = '{"status": "answered", "message": "Here are our best matches."}';
const params = (id, { session = 'test-sess-5', email = 'vikram.singh@example.com' } = {}) =>
  [id, session, email, 'Running shoes under 3000', '{"category": null, "budget_max": null}'];
const rowsFor = (id) => `SELECT count(*)::int AS n, max(customer_id) AS customer_id, max(status) AS status,
                         max(form_fields::text) AS form_fields FROM recommendation_requests WHERE external_request_id = '${id}'`;
const stored = (id, { session = 'test-sess-5', customer = VIKRAM, status = 'answered', age = '0 minutes' } = {}) =>
  `INSERT INTO recommendation_requests (external_request_id, session_id, customer_id, customer_message, reply, status, created_at)
   VALUES ('${id}', '${session}', ${customer}, 'Running shoes under 3000', ${status === 'received' ? 'NULL' : `'${REPLY}'`},
           '${status}', now() - interval '${age}');`;

test('save: a new request is stored once, status received, linked to the known customer', () => {
  const { rows, after } = queryFile(FILE, { params: params('test-req-5-a'), after: rowsFor('test-req-5-a') });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].is_new, true);
  assert.equal(typeof rows[0].request_row_id, 'number');
  assert.equal(rows[0].previous_reply, null);
  assert.equal(after[0].n, 1);
  assert.equal(after[0].status, 'received');
  assert.notEqual(after[0].customer_id, null);
  assert.equal(after[0].form_fields, '{"category": null, "budget_max": null}');
});

test('save: same request_id + same session + same customer is not new, returns the stored reply, still 1 row', () => {
  const { rows, after } = queryFile(FILE, { params: params('test-req-5-b'), setup: stored('test-req-5-b'), after: rowsFor('test-req-5-b') });
  assert.equal(rows[0].is_new, false);
  assert.deepEqual(rows[0].previous_reply, JSON.parse(REPLY));
  assert.equal(rows[0].previous_status, 'answered');
  assert.equal(after[0].n, 1);
});

test('save: same request_id, other session gets no previous reply (guests on both sides)', () => {
  const setup = stored('test-req-5-c', { session: 'test-sess-owner', customer: 'NULL' });
  const rows = queryFile(FILE, { params: params('test-req-5-c', { session: 'test-sess-other', email: '' }), setup });
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_reply, null);
  assert.equal(rows[0].previous_status, null);
});

test('save: same request_id and session but a different customer gets no previous reply', () => {
  const rows = queryFile(FILE, { params: params('test-req-5-d', { email: 'kavya.reddy@example.com' }), setup: stored('test-req-5-d') });
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_reply, null);
});

test('save: an unknown email is a guest (customer_id stays empty)', () => {
  const { after } = queryFile(FILE, { params: params('test-req-5-e', { email: 'nobody@example.com' }), after: rowsFor('test-req-5-e') });
  assert.equal(after[0].customer_id, null);
});

test('save: a request stuck at received for over 5 minutes runs again once (same owner)', () => {
  const setup = stored('test-req-5-f', { status: 'received', age: '6 minutes' });
  const rows = queryFile(FILE, { params: params('test-req-5-f'), setup });
  assert.equal(rows[0].is_new, true);
});

test('save: a stuck request resent twice in a row only runs again once', () => {
  const setup = stored('test-req-5-g', { status: 'received', age: '6 minutes' })
    + `UPDATE recommendation_requests SET context = jsonb_build_object('reprocessed_at', now() - interval '1 minute')
       WHERE external_request_id = 'test-req-5-g';`;
  const rows = queryFile(FILE, { params: params('test-req-5-g'), setup });
  assert.equal(rows[0].is_new, false);
});

test('save: a stuck request from someone else is not restarted', () => {
  const setup = stored('test-req-5-h', { status: 'received', age: '6 minutes' });
  const rows = queryFile(FILE, { params: params('test-req-5-h', { session: 'test-sess-other' }), setup });
  assert.equal(rows[0].is_new, false);
});
