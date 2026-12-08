'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/03-get-customer-context.sql (real database, as
// ecommerce_app, rolled back). Params: $1 customer_email, $2 session_id, $3 current conversation_id.
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('./pg');

const FILE = 'code-nodes/module-2b-ai-customer-support/03-get-customer-context.sql';

// 7 earlier turns in session test-sess-ctx (minutes 1..7), 1 turn in another session, then the current message.
const turns = Array.from({ length: 7 }, (_, i) => `('test-sess-ctx', 'test-ctx-${i + 1}', 'webhook', 'question ${i + 1}',
  'answer ${i + 1}', 'answered', timestamptz '2020-01-01 10:00:00+00' + interval '${i + 1} minutes')`).join(',\n');
const SETUP = `
INSERT INTO support_conversations (session_id, external_message_id, channel, customer_message, ai_response,
                                   conversation_status, created_at)
VALUES ${turns},
  ('test-sess-other', 'test-ctx-other', 'webhook', 'other session', 'other answer', 'answered', '2020-01-01 10:30:00+00'),
  ('test-sess-ctx', 'test-ctx-current', 'webhook', 'current question', NULL, 'received', '2020-01-01 10:40:00+00');`;
const CURRENT = { sql: `(SELECT id FROM support_conversations WHERE external_message_id = 'test-ctx-current')` };

test('context: unknown email → guest (no customer id or name), empty history for a new session', () => {
  const [row] = queryFile(FILE, { params: ['nobody-2020@example.com', 'test-sess-new', 0] });
  assert.equal(row.customer_id, null);
  assert.equal(row.customer_name, null);
  assert.deepEqual(row.history, []);
});

test('context: a known email returns the customer id and name (email matched case-insensitively)', () => {
  const [row] = queryFile(FILE, { params: ['Priya.Sharma@Example.com', 'test-sess-new', 0] });
  assert.equal(typeof row.customer_id, 'number');
  assert.equal(row.customer_name, 'Priya Sharma');
});

test('context: a turn from ANOTHER customer that reuses the session id is never shown', () => {
  // session ids come from the client, so someone could send another person's session id
  const setup = SETUP + `
  INSERT INTO support_conversations (session_id, external_message_id, customer_id, channel, customer_message, ai_response,
                                     conversation_status, created_at)
  VALUES ('test-sess-ctx', 'test-ctx-priya', (SELECT id FROM customers WHERE email = 'priya.sharma@example.com'),
          'webhook', 'priya secret question', 'priya secret answer', 'answered', '2020-01-01 10:35:00+00');`;
  const [row] = queryFile(FILE, { params: ['nobody-2020@example.com', 'test-sess-ctx', CURRENT], setup });
  assert.ok(!JSON.stringify(row.history).includes('priya secret'));
  const [own] = queryFile(FILE, { params: ['priya.sharma@example.com', 'test-sess-ctx', CURRENT], setup });
  assert.deepEqual(own.history.map((t) => t.customer_message), ['priya secret question']);
});

test('context: 7 earlier turns → only the last 5, oldest first; other sessions and the current message left out', () => {
  // the SETUP turns have no customer (guest), so a guest email sees them
  const [row] = queryFile(FILE, { params: ['nobody-2020@example.com', 'test-sess-ctx', CURRENT], setup: SETUP });
  assert.deepEqual(row.history.map((t) => t.customer_message),
    ['question 3', 'question 4', 'question 5', 'question 6', 'question 7']);
  assert.equal(row.history[4].ai_response, 'answer 7');
  assert.ok(row.history.every((t) => typeof t.created_at === 'string'));
});
