'use strict';
// Tests for code-nodes/module-1-order-management/endings/*.js: one "Ending" Code node per way a run ends.
// Each outputs the SUB · Finish run input (outcome + log fields, guard fields kept) and, except processed,
// the reply for the shared "Reply" node. Reply bodies are the exact bodies of the old Respond nodes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-1-order-management/endings/';
const guard = (over = {}) => ({ verdict: 'process', reason: null, webhook_id: 'wh-1-1', topic: 'orders/create',
  shop_domain: 'mock-store.myshopify.com', event_row_id: 55, body: { id: 820982911946154500, name: '#1011' }, ...over });
const order = { shopify_order_id: '820982911946154500', order_number: '#1011', is_simulated: true };
const validate = (over = {}) => ({ valid: true, errors: [], warnings: [], order, guard: guard(), ...over });
const V = (v = validate()) => ({ 'Validate & normalise order': { json: v } });

function common(row) {
  assert.equal(row.workflow_name, 'order-management');
  assert.equal(row.event_type, 'orders/create');
  assert.equal(row.execution_reference, '900');
  assert.equal('execution_status' in row, false, 'SUB · Finish run sets the status from outcome');
}
const run = (f, input, nodes) => runCodeNode(DIR + f, { executionId: '900', input, nodes });

test('duplicate webhook: skipped, 200, leaves the original delivery alone', async () => {
  const g = guard({ verdict: 'duplicate', reason: 'Webhook ID already seen (status: completed, received 2 times)' });
  const [row] = await run('duplicate-webhook.js', [g], { 'Guard: verify + de-duplicate': { json: g } });
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { reason: g.reason, webhook_id: 'wh-1-1', shopify_order_id: 820982911946154500 });
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.equal(row.status_code, 200);
  assert.deepEqual(row.body, { status: 'duplicate', reason: g.reason });
});

test('duplicate webhook while the first copy is still processing: 503 so Shopify retries later', async () => {
  const g = guard({ verdict: 'duplicate', http_status: 503, reason: 'Still being processed (received 2 times): retry later' });
  const [row] = await run('duplicate-webhook.js', [g], { 'Guard: verify + de-duplicate': { json: g } });
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.status_code, 503);
  assert.deepEqual(row.body, { status: 'busy', reason: g.reason });
});

test('rejected: 401, never recorded as a delivery, no alert', async () => {
  const g = guard({ verdict: 'rejected', reason: 'Signature does not match', event_row_id: null });
  const [row] = await run('rejected.js', [g], { 'Guard: verify + de-duplicate': { json: g } });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.error_message, 'Webhook rejected: Signature does not match');
  assert.deepEqual(row.details, { reason: 'invalid_signature', shop_domain: 'mock-store.myshopify.com', webhook_id: 'wh-1-1' });
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.equal(row.status_code, 401);
  assert.deepEqual(row.body, { status: 'rejected', reason: 'Signature does not match' });
});

test('invalid payload: rejected, 400, delivery marked failed', async () => {
  const v = { valid: false, errors: ['Missing order id'], warnings: [], guard: guard() };
  const [row] = await run('invalid-payload.js', [v], V(v));
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.error_message, 'Invalid payload: Missing order id');
  assert.deepEqual(row.details, { errors: ['Missing order id'], webhook_id: 'wh-1-1', shopify_order_id: 820982911946154500 });
  assert.equal(row.event_row_id, 55);
  assert.equal(row.event_status, 'failed');
  assert.equal(row.status_code, 400);
  assert.deepEqual(row.body, { status: 'invalid_payload', errors: ['Missing order id'] });
});

test('duplicate order: skipped, 200, delivery completed', async () => {
  const [row] = await run('duplicate-order.js', [{ is_new: false }], V());
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { reason: 'Order already stored (same shopify_order_id, different webhook ID)',
    shopify_order_id: '820982911946154500', order_number: '#1011', webhook_id: 'wh-1-1' });
  assert.equal(row.event_row_id, 55);
  assert.equal(row.event_status, 'completed');
  assert.equal(row.status_code, 200);
  assert.deepEqual(row.body, { status: 'duplicate_order', order_number: '#1011' });
});

test('DB failure: error (alert), 500, delivery failed so Shopify\'s retry is let through', async () => {
  const shapes = [
    [{ message: 'numeric field overflow' }, 'numeric field overflow'],
    [{ message: 'numeric field overflow', error: { description: 'A field with precision 12' } }, 'numeric field overflow: A field with precision 12'],
    [{ error: 'permission denied for table orders' }, 'permission denied for table orders'],
    [{}, 'unknown error'],
  ];
  for (const [input, reason] of shapes) {
    const [row] = await run('db-failure.js', [input], V());
    common(row);
    assert.equal(row.outcome, 'error');
    assert.equal(row.error_message, 'Database insert failed: ' + reason);
    assert.deepEqual(row.details, { shopify_order_id: '820982911946154500', order_number: '#1011', webhook_id: 'wh-1-1' });
    assert.equal(row.event_row_id, 55);
    assert.equal(row.event_status, 'failed');
    assert.equal(row.status_code, 500);
    assert.deepEqual(row.body, { status: 'error', reason: 'Order could not be stored; please retry' });
  }
});

// ── processed (the happy path: Shopify was already answered by "Respond 200 Accepted") ─────────────────
const classify = { order_db_id: 11, order_class: 'ready_to_fulfil', is_high_value: false, is_new_customer: true };
const procNodes = (email_status, email_error = null) => ({ ...V(), 'Classify order': { json: classify },
  'Prepare Slack message': { json: { text: '…', email_status, email_error, ai_status: 'ok' } } });
const slack = (ok) => [ok ? { slack_ok: true, slack_error: null } : { slack_ok: false, slack_error: 'channel_not_found' }];

test('processed: email and Slack fine → success, delivery completed, no reply fields', async () => {
  const [row] = await run('processed.js', slack(true), procNodes('sent'));
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.error_message, null);
  assert.equal(row.details.order_db_id, 11);
  assert.equal(row.details.email_status, 'sent');
  assert.equal(row.details.slack_ok, true);
  assert.equal(row.event_row_id, 55);
  assert.equal(row.event_status, 'completed');
  assert.equal(row.status_code, null);
  assert.equal(row.body, null);
});

test('processed: email failed → partial, delivery still completed (a retry must not send a 2nd email)', async () => {
  const [row] = await run('processed.js', slack(true), procNodes('failed', 'SMTP timeout'));
  assert.equal(row.outcome, 'partial');
  assert.equal(row.error_message, 'Confirmation email failed: SMTP timeout');
  assert.equal(row.event_status, 'completed');
});

test('processed: Slack failed → partial', async () => {
  const [row] = await run('processed.js', slack(false), procNodes('sent'));
  assert.equal(row.outcome, 'partial');
  assert.equal(row.error_message, 'Slack notification failed: channel_not_found');
});

test('processed: email and Slack both failed → partial with both reasons', async () => {
  const [row] = await run('processed.js', slack(false), procNodes('failed', 'SMTP timeout'));
  assert.equal(row.outcome, 'partial');
  assert.equal(row.error_message, 'Confirmation email failed: SMTP timeout; Slack notification failed: channel_not_found');
});
