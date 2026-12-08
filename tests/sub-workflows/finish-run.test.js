'use strict';
// Tests for code-nodes/sub-finish-run/{01-prepare,02-log-entry,03-result}.js (SUB · Finish run).
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/sub-finish-run/';
const ending = (over = {}) => ({
  outcome: 'success', workflow_name: 'customer-support', event_type: 'support/message', execution_reference: '700',
  error_message: null, details: { message_id: 'msg-1' }, event_row_id: null, event_status: null, ...over,
});
const prepare = async (over) => (await runCodeNode(DIR + '01-prepare.js', { input: [ending(over)] }))[0];
const KEYS = ['outcome', 'workflow_name', 'event_type', 'execution_reference', 'execution_status', 'error_message',
  'details', 'event_row_id', 'event_status', 'alert', 'text'];

test('prepare: each outcome maps to its status, only error alerts', async () => {
  const map = { success: 'success', skipped: 'skipped_duplicate', partial: 'partial', rejected: 'failed', error: 'failed' };
  for (const [outcome, status] of Object.entries(map)) {
    const out = await prepare({ outcome, error_message: outcome === 'error' ? 'boom' : null });
    assert.equal(out.execution_status, status, outcome);
    assert.equal(out.alert, outcome === 'error', outcome);
    if (outcome !== 'error') assert.equal(out.text, null, outcome);
  }
});

test('prepare: error alert text has only the first line of the error, no query or customer text', async () => {
  const out = await prepare({ outcome: 'error',
    error_message: 'Saving the support message failed: permission denied\nINSERT INTO support_conversations VALUES (\'Where is my order\')' });
  assert.equal(out.text, 'ALERT customer-support failed: Saving the support message failed: permission denied (execution 700)');
  assert.ok(!out.text.includes('Where is my order'));
  assert.ok(!out.text.includes('INSERT'));
  // the log keeps the full error message (automation_logs is internal)
  assert.ok(out.error_message.includes('INSERT'));
});

test('prepare: alert text keeps at most 200 characters of the error', async () => {
  const long = 'x'.repeat(300);
  const out = await prepare({ outcome: 'error', error_message: long });
  assert.equal(out.text, `ALERT customer-support failed: ${'x'.repeat(200)} (execution 700)`);
});

test('prepare: error with no message still alerts', async () => {
  const out = await prepare({ outcome: 'error', error_message: null });
  assert.equal(out.text, 'ALERT customer-support failed: no error message (execution 700)');
});

test('prepare: unknown outcome is logged as failed and alerted', async () => {
  const out = await prepare({ outcome: 'sucess' });
  assert.equal(out.execution_status, 'failed');
  assert.equal(out.alert, true);
  assert.equal(out.error_message, 'Unknown outcome "sucess"');
  assert.equal(out.text, 'ALERT customer-support failed: Unknown outcome "sucess" (execution 700)');
});

test('prepare: missing outcome is unknown', async () => {
  const input = ending(); delete input.outcome;
  const [out] = await runCodeNode(DIR + '01-prepare.js', { input: [input] });
  assert.equal(out.error_message, 'Unknown outcome "undefined"');
  assert.equal(out.alert, true);
});

test('prepare: unknown outcome keeps the original error', async () => {
  const out = await prepare({ outcome: 'x', error_message: 'boom' });
  assert.equal(out.error_message, 'Unknown outcome "x": boom');
});

test('prepare: only whitelisted keys pass on (no reply body, no status code)', async () => {
  const out = await prepare({ status_code: 200, body: { status: 'answered', reply: 'Your order #1005 is paid.' } });
  assert.deepEqual(Object.keys(out).sort(), [...KEYS].sort());
  assert.ok(!JSON.stringify(out).includes('Your order'));
});

test('prepare: defaults for details and the webhook-guard fields', async () => {
  const input = ending(); delete input.details; delete input.event_row_id; delete input.event_status;
  const [out] = await runCodeNode(DIR + '01-prepare.js', { input: [input] });
  assert.deepEqual(out.details, {});
  assert.equal(out.event_row_id, null);
  assert.equal(out.event_status, null);
});

test('prepare: webhook-guard fields pass through unchanged', async () => {
  const out = await prepare({ event_row_id: 42, event_status: 'completed' });
  assert.equal(out.event_row_id, 42);
  assert.equal(out.event_status, 'completed');
});

test('log entry: the Prepare item without alert and text', async () => {
  const p = await prepare({ outcome: 'error', error_message: 'boom' });
  const [out] = await runCodeNode(DIR + '02-log-entry.js', { input: [{ slack_ok: true }], nodes: { Prepare: { json: p } } });
  assert.equal('alert' in out, false);
  assert.equal('text' in out, false);
  assert.equal(out.execution_status, 'failed');
  assert.equal(out.error_message, 'boom');
});

test('result: logged and alerted', async () => {
  const [out] = await runCodeNode(DIR + '03-result.js', { input: [{ log_id: 9, events_closed: 0 }],
    nodes: { 'Alert on Slack': { json: { slack_ok: true, slack_error: null } } } });
  assert.deepEqual(out, { logged: true, alerted: true });
});

test('result: log failed and no alert branch → nothing thrown', async () => {
  const [out] = await runCodeNode(DIR + '03-result.js', { input: [{ error: 'connect ECONNREFUSED postgres:5432' }],
    nodes: { 'Alert on Slack': { isExecuted: false } } });
  assert.deepEqual(out, { logged: false, alerted: false });
});

test('result: alert tried but Slack failed → alerted false', async () => {
  const [out] = await runCodeNode(DIR + '03-result.js', { input: [{ log_id: 10 }],
    nodes: { 'Alert on Slack': { json: { slack_ok: false, slack_error: 'channel_not_found' } } } });
  assert.deepEqual(out, { logged: true, alerted: false });
});
