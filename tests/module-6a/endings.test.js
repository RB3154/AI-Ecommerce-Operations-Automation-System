'use strict';
// Tests for code-nodes/module-6a-inventory-update/endings/*.js: one "Ending" Code node per way a run ends.
// Each outputs the SUB · Finish run input (outcome + log fields, guard fields kept) and, except processed,
// the reply for the shared "Reply" node. Reply bodies are the exact bodies of the old Respond nodes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-6a-inventory-update/endings/';
const guard = (over = {}) => ({ verdict: 'process', reason: null, webhook_id: 'wh-6a-1', topic: 'inventory_levels/update',
  shop_domain: 'demo.myshopify.com', event_row_id: 77, body: { inventory_item_id: 9000000001, available: 4 }, ...over });
const validate = (over = {}) => ({ valid: true, errors: [], guard: guard(),
  update: { inventory_item_id: '9000000001', location_id: null, available: 4, shopify_updated_at: null, is_simulated: true }, ...over });

function common(row) {
  assert.equal(row.workflow_name, 'inventory-update');
  assert.equal(row.event_type, 'inventory_levels/update');
  assert.equal(row.execution_reference, '800');
  assert.equal('execution_status' in row, false, 'SUB · Finish run sets the status from outcome');
}

test('duplicate webhook: skipped, 200, leaves the original delivery alone', async () => {
  const g = guard({ verdict: 'duplicate', reason: 'Webhook ID already seen (status: completed, received 2 times)' });
  const [row] = await runCodeNode(DIR + 'duplicate-webhook.js', { executionId: '800', input: [g],
    nodes: { 'Guard: verify + de-duplicate': { json: g } } });
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { reason: g.reason, webhook_id: 'wh-6a-1', inventory_item_id: 9000000001 });
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.equal(row.status_code, 200);
  assert.deepEqual(row.body, { status: 'duplicate', reason: g.reason });
});

test('duplicate webhook while the first copy is still processing: 503 so Shopify retries later', async () => {
  const g = guard({ verdict: 'duplicate', http_status: 503, reason: 'Still being processed (received 2 times): retry later' });
  const [row] = await runCodeNode(DIR + 'duplicate-webhook.js', { executionId: '800', input: [g],
    nodes: { 'Guard: verify + de-duplicate': { json: g } } });
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.status_code, 503);
  assert.deepEqual(row.body, { status: 'busy', reason: g.reason });
});

test('rejected: 401, never recorded as a delivery', async () => {
  const g = guard({ verdict: 'rejected', reason: 'Invalid HMAC signature', event_row_id: null });
  const [row] = await runCodeNode(DIR + 'rejected.js', { executionId: '800', input: [g],
    nodes: { 'Guard: verify + de-duplicate': { json: g } } });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.error_message, 'Webhook rejected: Invalid HMAC signature');
  assert.deepEqual(row.details, { reason: 'invalid_signature', shop_domain: 'demo.myshopify.com', webhook_id: 'wh-6a-1' });
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.equal(row.status_code, 401);
  assert.deepEqual(row.body, { status: 'rejected', reason: 'Invalid HMAC signature' });
});

test('invalid payload: rejected, 400, delivery marked failed', async () => {
  const v = validate({ valid: false, errors: ['Missing or invalid inventory_item_id'] });
  const [row] = await runCodeNode(DIR + 'invalid-payload.js', { executionId: '800', input: [v],
    nodes: { 'Validate inventory update': { json: v } } });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.error_message, 'Invalid payload: Missing or invalid inventory_item_id');
  assert.deepEqual(row.details, { errors: ['Missing or invalid inventory_item_id'], webhook_id: 'wh-6a-1', inventory_item_id: 9000000001 });
  assert.equal(row.event_row_id, 77);
  assert.equal(row.event_status, 'failed');
  assert.equal(row.status_code, 400);
  assert.deepEqual(row.body, { status: 'invalid_payload', errors: ['Missing or invalid inventory_item_id'] });
});

test('unknown product: rejected (no alert), 200, delivery completed (a retry would fail the same way)', async () => {
  const v = validate();
  const saved = { product_found: false, inventory_item_id: '9000000001', product_id: null };
  const [row] = await runCodeNode(DIR + 'unknown-product.js', { executionId: '800', input: [saved],
    nodes: { 'Validate inventory update': { json: v } } });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.error_message, 'Unknown inventory item 9000000001: no product has this shopify_inventory_item_id');
  assert.deepEqual(row.details, { reason: 'unknown_product', inventory_item_id: '9000000001', available: 4, webhook_id: 'wh-6a-1' });
  assert.equal(row.event_row_id, 77);
  assert.equal(row.event_status, 'completed');
  assert.equal(row.status_code, 200);
  assert.deepEqual(row.body, { status: 'unknown_product', inventory_item_id: '9000000001' });
});

test('DB failure: error (alert), 500, delivery marked failed so Shopify\'s retry is let through', async () => {
  const v = validate();
  const shapes = [
    [{ message: 'connect ECONNREFUSED postgres:5432' }, 'connect ECONNREFUSED postgres:5432'],
    [{ message: 'Connection lost', error: { description: 'socket hang up' } }, 'Connection lost: socket hang up'],
    [{ error: 'permission denied for table products' }, 'permission denied for table products'],
    [{}, 'unknown error'],
  ];
  for (const [input, reason] of shapes) {
    const [row] = await runCodeNode(DIR + 'db-failure.js', { executionId: '800', input: [input],
      nodes: { 'Validate inventory update': { json: v } } });
    common(row);
    assert.equal(row.outcome, 'error');
    assert.equal(row.error_message, 'Database update failed: ' + reason);
    assert.deepEqual(row.details, { inventory_item_id: '9000000001', available: 4, webhook_id: 'wh-6a-1' });
    assert.equal(row.event_row_id, 77);
    assert.equal(row.event_status, 'failed');
    assert.equal(row.status_code, 500);
    assert.deepEqual(row.body, { status: 'error', reason: 'Stock level could not be stored; please retry' });
  }
});

// ── processed (the happy path: Shopify was already answered by "Respond 200 Accepted") ─────────────────
const decide = (alert) => ({ alert, alert_type: alert ? 'low_stock' : null, product_id: 3, sku: 'SPK-001',
  previous_quantity: 12, current_quantity: 4, threshold: 5, previous_status: 'in_stock',
  current_status: alert ? 'low_stock' : 'in_stock' });
const procNodes = (alert) => ({ 'Validate inventory update': { json: validate() }, 'Decide alert': { json: decide(alert) } });

test('processed: no status change → success, no Slack, delivery completed, no reply fields', async () => {
  const [row] = await runCodeNode(DIR + 'processed.js', { executionId: '800', input: [decide(false)], nodes: procNodes(false) });
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.error_message, null);
  assert.equal(row.details.alert_type, null);
  assert.equal(row.details.slack_ok, null);
  assert.equal(row.details.is_simulated, true);
  assert.equal(row.event_row_id, 77);
  assert.equal(row.event_status, 'completed');
  assert.equal(row.status_code, null);
  assert.equal(row.body, null);
});

test('processed: alert posted → success', async () => {
  const [row] = await runCodeNode(DIR + 'processed.js', { executionId: '800',
    input: [{ slack_ok: true, slack_error: null }], nodes: procNodes(true) });
  assert.equal(row.outcome, 'success');
  assert.equal(row.details.alert_type, 'low_stock');
  assert.equal(row.details.slack_ok, true);
});

test('processed: Slack failed → partial, but the delivery is still completed (the stock IS saved)', async () => {
  const [row] = await runCodeNode(DIR + 'processed.js', { executionId: '800',
    input: [{ slack_ok: false, slack_error: 'channel_not_found' }], nodes: procNodes(true) });
  assert.equal(row.outcome, 'partial');
  assert.equal(row.error_message, 'Slack alert failed: channel_not_found');
  assert.equal(row.details.slack_ok, false);
  assert.equal(row.event_status, 'completed');
});
