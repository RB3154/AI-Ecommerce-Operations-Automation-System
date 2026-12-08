'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/endings/*.js: one "Ending" Code node per way a run ends.
// Each outputs the SUB · Finish run input (outcome + log fields) and, except escalated, the reply
// (status_code + body) for the shared "Reply" node.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-2b-ai-customer-support/endings/';
const msg = { message_id: 'msg-2001', session_id: 'sess-01', customer_email: 'kavya.reddy@example.com',
  message: 'Where is my order #1005?', channel: 'webhook' };
const valid = { 'Validate message': { json: { ok: true, errors: [], msg } } };
const ERROR_SHAPES = [
  [{ message: 'connect ECONNREFUSED postgres:5432' }, 'connect ECONNREFUSED postgres:5432'],
  [{ error: 'permission denied for table support_conversations' }, 'permission denied for table support_conversations'],
  [{ error: { message: 'Connection lost', description: 'socket hang up' } }, 'Connection lost: socket hang up'],
  [{}, 'unknown error'],
];

function common(row) {
  assert.equal(row.workflow_name, 'customer-support');
  assert.equal(row.event_type, 'support/message');
  assert.equal(row.execution_reference, '700');
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.equal('execution_status' in row, false, 'SUB · Finish run sets the status from outcome');
  // the customer's words and email stay in support_conversations, not in the log fields
  const logPart = JSON.stringify({ e: row.error_message, d: row.details });
  assert.ok(!logPart.includes('kavya.reddy@example.com'));
  assert.ok(!logPart.includes('Where is my order'));
}

test('invalid: rejected, 400 with every validation error', async () => {
  const [row] = await runCodeNode(DIR + 'invalid.js', {
    executionId: '700',
    nodes: { 'Validate message': { json: { ok: false, errors: ['message is required', 'session_id is required'],
      msg: { ...msg, message: '', session_id: '' } } } },
  });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.error_message, 'Invalid support message: message is required; session_id is required');
  assert.deepEqual(row.details, { message_id: 'msg-2001', errors: ['message is required', 'session_id is required'] });
  assert.equal(row.status_code, 400);
  assert.deepEqual(row.body, { status: 'invalid', errors: ['message is required', 'session_id is required'] });
});

test('duplicate: skipped, 200 with the earlier reply', async () => {
  const save = { conversation_id: 41, is_new: false, previous_reply: 'Earlier reply.', previous_status: 'answered' };
  const [row] = await runCodeNode(DIR + 'duplicate.js', { executionId: '700', nodes: { ...valid, 'Save message': { json: save } } });
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { message_id: 'msg-2001', conversation_id: 41, previous_status: 'answered' });
  assert.equal(row.status_code, 200);
  assert.deepEqual(row.body, { status: 'duplicate', conversation_status: 'answered', reply: 'Earlier reply.' });
});

test('duplicate: still being worked on → the default reply text', async () => {
  const save = { conversation_id: 42, is_new: false, previous_reply: null, previous_status: 'received' };
  const [row] = await runCodeNode(DIR + 'duplicate.js', { executionId: '700', nodes: { ...valid, 'Save message': { json: save } } });
  assert.equal(row.body.reply, 'We already received this message and are working on it.');
});

test('db-failure (Save failed): error, 500, in any of n8n\'s error shapes', async () => {
  for (const [input, reason] of ERROR_SHAPES) {
    const [row] = await runCodeNode(DIR + 'db-failure.js', { executionId: '700', input: [input], nodes: valid });
    common(row);
    assert.equal(row.outcome, 'error');
    assert.equal(row.error_message, 'Saving the support message failed: ' + reason);
    assert.deepEqual(row.details, { message_id: 'msg-2001' });
    assert.equal(row.status_code, 500);
    assert.deepEqual(row.body, { status: 'error', reason: 'Message could not be saved, please try again' });
  }
});

test('context-failure: error, 500 with the polite text, in any of n8n\'s error shapes', async () => {
  const nodes = { ...valid, 'Save message': { json: { conversation_id: 57, is_new: true } } };
  for (const [input, reason] of ERROR_SHAPES) {
    const [row] = await runCodeNode(DIR + 'context-failure.js', { executionId: '700', input: [input], nodes });
    common(row);
    assert.equal(row.outcome, 'error');
    assert.equal(row.error_message, 'Reading the customer context failed: ' + reason);
    assert.deepEqual(row.details, { message_id: 'msg-2001', conversation_id: 57 });
    assert.equal(row.status_code, 500);
    assert.deepEqual(row.body, { status: 'error',
      reason: "Sorry, we couldn't process your message right now. Please try again in a few minutes." });
  }
});

// ── escalated ────────────────────────────────────────────────────────────────────────────────────────
const escNodes = {
  ...valid,
  'Save message': { json: { conversation_id: 57, is_new: true } },
  'Decide route': { json: { route: 'escalate', reason: 'human_requested',
    form: { intent: 'general_inquiry', confidence: 0.9, order_number: null, wants_human: true, upset: false,
      needs_business_decision: false } } },
  'Escalation': { json: { reason: 'human_requested', reply: 'A member of our team will get back to you.' } },
  // the Respond node passes on whichever "Update conversation (escalated)" output reached it
  'Respond 200 (a person will reply)': { json: { conversation_id: 57, conversation_status: 'escalated' } },
};
const SLACK_OK = { slack_ok: true, slack_error: null };
const SLACK_FAIL = { slack_ok: false, slack_error: 'channel_not_found' };

test('escalated: saved and Slack worked → success, no reply fields (the holding reply was already sent)', async () => {
  const [row] = await runCodeNode(DIR + 'escalated.js', { executionId: '700', input: [SLACK_OK], nodes: escNodes });
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { message_id: 'msg-2001', conversation_id: 57, outcome: 'escalated',
    reason: 'human_requested', intent: 'general_inquiry', confidence: 0.9, slack_ok: true, saved: true, is_simulated: true });
  assert.equal(row.status_code, null);
  assert.equal(row.body, null);
});

test('escalated: Slack failed → partial (the customer still got the holding reply, the row is saved)', async () => {
  const [row] = await runCodeNode(DIR + 'escalated.js', { executionId: '700', input: [SLACK_FAIL], nodes: escNodes });
  assert.equal(row.outcome, 'partial');
  assert.equal(row.error_message, 'Escalation saved and customer told, but the Slack alert failed: channel_not_found');
  assert.equal(row.details.slack_ok, false);
});

test('escalated: update failed → error even though Slack worked', async () => {
  const nodes = { ...escNodes, 'Respond 200 (a person will reply)': { json: { error: 'Connection lost' } } };
  const [row] = await runCodeNode(DIR + 'escalated.js', { executionId: '700', input: [SLACK_OK], nodes });
  common(row);
  assert.equal(row.outcome, 'error');
  assert.equal(row.error_message, 'Escalation not saved (customer told, team alerted): Connection lost');
  assert.equal(row.details.saved, false);
});

test('escalated: update and Slack both failed → the error names both', async () => {
  const nodes = { ...escNodes, 'Respond 200 (a person will reply)': { json: { message: 'Connection lost' } } };
  const [row] = await runCodeNode(DIR + 'escalated.js', { executionId: '700', input: [SLACK_FAIL], nodes });
  assert.equal(row.outcome, 'error');
  assert.equal(row.error_message,
    'Escalation not saved (customer told): Connection lost; the Slack alert failed too: channel_not_found');
});

test('escalated: AI off or classifier failed → no form, intent and confidence empty', async () => {
  const nodes = { ...escNodes,
    'Decide route': { json: { route: 'escalate', reason: 'ai_disabled', form: null } },
    'Escalation': { json: { reason: 'ai_disabled', reply: 'x' } } };
  const [row] = await runCodeNode(DIR + 'escalated.js', { executionId: '700', input: [SLACK_OK], nodes });
  assert.equal(row.details.reason, 'ai_disabled');
  assert.equal(row.details.intent, null);
  assert.equal(row.details.confidence, null);
});

// ── answered ─────────────────────────────────────────────────────────────────────────────────────────
const ansNodes = { ...escNodes,
  'Decide route': { json: { route: 'answer', reason: null, form: { intent: 'order_inquiry', confidence: 0.92,
    order_number: '1005', wants_human: false, upset: false, needs_business_decision: false } } },
  'Check reply': { json: { ok: true, reply: 'Your order #1005 is paid and has not shipped yet.', problems: [],
    escalate_reason: null, tools_used: ['get_order_status'], sources: [] } } };

test('answered: success, 200 with the reply; the log has intent, tools and sources but no reply text', async () => {
  const [row] = await runCodeNode(DIR + 'answered.js', {
    executionId: '700', input: [{ conversation_id: 57, conversation_status: 'answered' }], nodes: ansNodes });
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { message_id: 'msg-2001', conversation_id: 57, outcome: 'answered',
    intent: 'order_inquiry', confidence: 0.92, tools_used: ['get_order_status'], sources: [], saved: true, is_simulated: true });
  assert.ok(!JSON.stringify(row.details).includes('has not shipped'));
  assert.equal(row.status_code, 200);
  assert.deepEqual(row.body, { status: 'answered', reply: 'Your order #1005 is paid and has not shipped yet.' });
});

test('answered: update failed → error, but the customer still gets the reply', async () => {
  for (const [input, reason] of ERROR_SHAPES.slice(0, 3)) {
    const [row] = await runCodeNode(DIR + 'answered.js', { executionId: '700', input: [input], nodes: ansNodes });
    common(row);
    assert.equal(row.outcome, 'error');
    assert.equal(row.error_message, 'Answer sent but not saved: ' + reason);
    assert.equal(row.details.saved, false);
    assert.equal(row.status_code, 200);
    assert.deepEqual(row.body, { status: 'answered', reply: 'Your order #1005 is paid and has not shipped yet.' });
  }
});
