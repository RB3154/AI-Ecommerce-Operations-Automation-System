'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/11-update-conversation.sql (real database, as
// ecommerce_app, rolled back). Params in order: conversation_id, status, intent, confidence, reply, reason, context JSON.
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('./pg');

const FILE = 'code-nodes/module-2b-ai-customer-support/11-update-conversation.sql';
const SETUP = `
INSERT INTO support_conversations (session_id, external_message_id, channel, customer_message)
VALUES ('test-sess-upd', 'test-upd-1', 'webhook', 'first'), ('test-sess-upd', 'test-upd-2', 'webhook', 'second');`;
const ID1 = { sql: `(SELECT id FROM support_conversations WHERE external_message_id = 'test-upd-1')` };
const AFTER = `SELECT external_message_id, conversation_status, detected_intent, intent_confidence::float AS confidence,
                      ai_response, escalation_reason, context
               FROM support_conversations WHERE session_id = 'test-sess-upd' ORDER BY external_message_id`;

test('update: escalated row gets status, intent, confidence, reply, reason and context; the other row is untouched', () => {
  const { rows, after } = queryFile(FILE, {
    setup: SETUP, after: AFTER,
    params: [ID1, 'escalated', 'complaint', 0.876, 'A member of our team will get back to you.', 'customer_upset',
      JSON.stringify({ route: 'escalate', form: { upset: true } })],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].conversation_status, 'escalated');
  const [one, two] = after;
  assert.equal(one.conversation_status, 'escalated');
  assert.equal(one.detected_intent, 'complaint');
  assert.equal(one.confidence, 0.88);                 // NUMERIC(3,2): rounded
  assert.equal(one.ai_response, 'A member of our team will get back to you.');
  assert.equal(one.escalation_reason, 'customer_upset');
  assert.deepEqual(one.context, { route: 'escalate', form: { upset: true } });
  assert.equal(two.conversation_status, 'received');
  assert.equal(two.ai_response, null);
});

test('update: empty intent/confidence/reason (AI off) are stored as empty (NULL), not as text', () => {
  const { after } = queryFile(FILE, {
    setup: SETUP, after: AFTER,
    params: [ID1, 'escalated', '', '', 'A member of our team will get back to you.', 'ai_disabled', ''],
  });
  assert.equal(after[0].detected_intent, null);
  assert.equal(after[0].confidence, null);
  assert.equal(after[0].escalation_reason, 'ai_disabled');
  assert.deepEqual(after[0].context, {});
});

test('update: answered row keeps reason empty', () => {
  const { after } = queryFile(FILE, {
    setup: SETUP, after: AFTER,
    params: [ID1, 'answered', 'order_inquiry', 0.95, 'Your order is paid and not yet shipped.', null, '{}'],
  });
  assert.equal(after[0].conversation_status, 'answered');
  assert.equal(after[0].escalation_reason, null);
});
