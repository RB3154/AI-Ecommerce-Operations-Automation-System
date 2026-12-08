'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/02-save-message.sql (real database, as ecommerce_app,
// rolled back). Params: $1 message_id, $2 session_id, $3 customer_email, $4 channel, $5 message.
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('./pg');

const FILE = 'code-nodes/module-2b-ai-customer-support/02-save-message.sql';
const KAVYA = "(SELECT id FROM customers WHERE lower(email) = 'kavya.reddy@example.com')";
const PRIYA = "(SELECT id FROM customers WHERE lower(email) = 'priya.sharma@example.com')";
const params = (id, email = 'kavya.reddy@example.com') =>
  [id, 'test-sess-2020', email, 'webhook', 'Where is my order #1005?'];
const countRows = (id) => `SELECT count(*)::int AS n, max(customer_id) AS customer_id, max(conversation_status) AS status
                           FROM support_conversations WHERE external_message_id = '${id}'`;

test('save: a new message_id is stored once, status received, linked to the known customer', () => {
  const { rows, after } = queryFile(FILE, { params: params('test-msg-2020-a'), after: countRows('test-msg-2020-a') });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].is_new, true);
  assert.equal(typeof rows[0].conversation_id, 'number');
  assert.equal(rows[0].previous_reply, null);
  assert.equal(after[0].n, 1);
  assert.equal(after[0].status, 'received');
  assert.notEqual(after[0].customer_id, null);
});

test('save: the same message_id again is not new, returns the earlier reply, and still only 1 row', () => {
  const setup = `INSERT INTO support_conversations (session_id, external_message_id, customer_id, channel, customer_message,
                   ai_response, conversation_status)
                 VALUES ('test-sess-2020', 'test-msg-2020-b', ${KAVYA}, 'webhook', 'Where is my order #1005?',
                   'Your order #1005 is paid and not yet shipped.', 'answered');`;
  const { rows, after } = queryFile(FILE, { params: params('test-msg-2020-b'), setup, after: countRows('test-msg-2020-b') });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_reply, 'Your order #1005 is paid and not yet shipped.');
  assert.equal(rows[0].previous_status, 'answered');
  assert.equal(after[0].n, 1);
});

test('save: an unknown email is a guest (customer_id stays empty)', () => {
  const { after } = queryFile(FILE, { params: params('test-msg-2020-c', 'nobody-2020@example.com'),
    after: countRows('test-msg-2020-c') });
  assert.equal(after[0].n, 1);
  assert.equal(after[0].customer_id, null);
});

// ── resend of a stuck message (SUB · Finish run plan, Task 3) ──────────────────────────────────────────
// A row still 'received' whose last attempt is over 5 minutes old was never answered (the run broke after
// the save): a resend is processed again. Younger rows, or one just reprocessed, stay duplicates, so a
// double click while the first run is still working is never answered twice.
const stuck = (id, { status = 'received', age = '10 minutes', reprocessedAgo = null, reply = null,
                     session = 'test-sess-2020', customer = KAVYA } = {}) =>
  `INSERT INTO support_conversations (session_id, external_message_id, customer_id, channel, customer_message, ai_response,
     conversation_status, context, created_at)
   VALUES ('${session}', '${id}', ${customer}, 'webhook', 'Where is my order #1005?', ${reply ? `'${reply}'` : 'NULL'},
     '${status}', ${reprocessedAgo ? `jsonb_build_object('reprocessed_at', now() - interval '${reprocessedAgo}')` : `'{}'::jsonb`},
     now() - interval '${age}');`;
const rowState = (id) => `SELECT count(*)::int AS n, max(context->>'reprocessed_at') AS reprocessed_at
                          FROM support_conversations WHERE external_message_id = '${id}'`;

test('save: a stuck received message older than 5 minutes is processed again', () => {
  const id = 'test-msg-2020-d';
  const { rows, after } = queryFile(FILE, { params: params(id), setup: stuck(id), after: rowState(id) });
  assert.equal(rows[0].is_new, true);
  assert.equal(rows[0].previous_reply, null);
  assert.equal(rows[0].previous_status, null);
  assert.equal(after[0].n, 1);
  assert.notEqual(after[0].reprocessed_at, null);
});

test('save: a received message under 5 minutes old is still a duplicate (first run may still be working)', () => {
  const id = 'test-msg-2020-e';
  const { rows, after } = queryFile(FILE, { params: params(id), setup: stuck(id, { age: '2 minutes' }), after: rowState(id) });
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_status, 'received');
  assert.equal(after[0].reprocessed_at, null);
});

test('save: a message reprocessed 1 minute ago is a duplicate, even though it was created long ago', () => {
  const id = 'test-msg-2020-f';
  const rows = queryFile(FILE, { params: params(id), setup: stuck(id, { age: '20 minutes', reprocessedAgo: '1 minute' }) });
  assert.equal(rows[0].is_new, false);
});

test('save: an old answered message is still a duplicate with its reply', () => {
  const id = 'test-msg-2020-g';
  const { rows, after } = queryFile(FILE, { params: params(id),
    setup: stuck(id, { status: 'answered', age: '1 hour', reply: 'Your order is paid.' }), after: rowState(id) });
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_reply, 'Your order is paid.');
  assert.equal(rows[0].previous_status, 'answered');
  assert.equal(after[0].reprocessed_at, null);
});

// ── a message_id reused by someone else (security review) ──────────────────────────────────────────────
// message_ids come from the sender. If another session or customer sends a message_id that already exists,
// it is a duplicate (never saved twice) but gets NONE of the first person's reply or status, and cannot
// restart their stuck row.
test('save: same message_id from another session → duplicate, but no earlier reply or status leaks', () => {
  const id = 'test-msg-2020-h';
  const rows = queryFile(FILE, { params: params(id),
    setup: stuck(id, { status: 'answered', age: '1 hour', reply: 'Order #1001 is shipped.', session: 'other-sess-2020' }) });
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_reply, null);
  assert.equal(rows[0].previous_status, null);
});

test('save: same message_id from another customer → no earlier reply', () => {
  const id = 'test-msg-2020-i';
  const rows = queryFile(FILE, { params: params(id),
    setup: stuck(id, { status: 'answered', age: '1 hour', reply: 'Order #1001 is shipped.', customer: PRIYA }) });
  assert.equal(rows[0].is_new, false);
  assert.equal(rows[0].previous_reply, null);
});

test('save: someone else cannot restart a stuck row', () => {
  const id = 'test-msg-2020-j';
  const { rows, after } = queryFile(FILE, { params: params(id), setup: stuck(id, { customer: PRIYA }), after: rowState(id) });
  assert.equal(rows[0].is_new, false);
  assert.equal(after[0].reprocessed_at, null);
});
