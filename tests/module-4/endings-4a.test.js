'use strict';
// Tests for code-nodes/module-4a-cart-received/endings/*.js: one "Ending" Code node per way a 4a run ends.
// Each outputs the SUB · Finish run input plus the reply for the shared "Reply" node.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-4a-cart-received/endings/';
const guard = (over = {}) => ({ verdict: 'process', reason: null, webhook_id: 'wh-4a-1', topic: 'checkouts/create',
  shop_domain: 'demo.myshopify.com', event_row_id: 77, body: { id: 3300000004, email: 'neha.kapoor@example.com' }, ...over });
const validate = (over = {}) => ({ ok: true, errors: [], completed: false, guard: guard(), checkout: {
  checkout_id: '3300000004', email: 'neha.kapoor@example.com', first_name: 'Neha', accepts_marketing: true,
  recovery_url: 'https://mock-store.local/x', currency: 'INR', abandoned_at: '2026-11-29T03:35:00.000Z',
  line_items: [{ title: 'Fitness Smartwatch', quantity: 1, price: 7499 }], cart_value: 7499, is_simulated: true }, ...over });
const saved = (over = {}) => ({ cart_row_id: 12, save_result: 'new', customer_found: true, ...over });

const run = (file, { input, v = validate(), s = saved(), g = guard() } = {}) => runCodeNode(DIR + file, {
  executionId: '900', input: [input || s],
  nodes: { 'Guard: verify + de-duplicate': { json: g }, 'Validate checkout': { json: v }, 'Save cart': { json: s } },
}).then((r) => r[0]);

function common(row) {
  assert.equal(row.workflow_name, 'cart-received');
  assert.equal(row.event_type, 'checkouts/create');
  assert.equal(row.execution_reference, '900');
  const text = JSON.stringify(row.details);
  assert.ok(!text.includes('neha.kapoor@example.com'), 'details never contain the email');
  assert.ok(!text.includes('Neha'), 'details never contain the first name');
}

test('endings-4a: saved is success, 200, completed, simulated', async () => {
  const row = await run('saved.js');
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.status_code, 200);
  assert.equal(row.event_row_id, 77);
  assert.equal(row.event_status, 'completed');
  assert.deepEqual(row.body, { status: 'saved', simulated: true });
  assert.deepEqual(row.details, { checkout_id: '3300000004', cart_row_id: 12, customer_found: true, accepts_marketing: true,
    line_count: 1, cart_value: 7499, webhook_id: 'wh-4a-1', is_simulated: true });
});

test('endings-4a: duplicate webhook is skipped, 200, original event untouched', async () => {
  const g = guard({ verdict: 'duplicate', reason: 'Webhook ID already seen (status: completed, received 2 times)' });
  const row = await run('duplicate-webhook.js', { input: g, g });
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.status_code, 200);
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.deepEqual(row.body, { status: 'duplicate' });
  assert.deepEqual(row.details, { reason: g.reason, webhook_id: 'wh-4a-1', checkout_id: '3300000004' });
});

test('endings-4a: duplicate webhook while the first copy is still processing: 503 so Shopify retries later', async () => {
  const g = guard({ verdict: 'duplicate', http_status: 503, reason: 'Still being processed (received 2 times): retry later' });
  const row = await run('duplicate-webhook.js', { input: g, g });
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.status_code, 503);
  assert.deepEqual(row.body, { status: 'busy' });
});

test('endings-4a: duplicate checkout is skipped, 200, completed', async () => {
  const row = await run('duplicate-checkout.js', { s: saved({ cart_row_id: null, save_result: 'duplicate' }) });
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.status_code, 200);
  assert.equal(row.event_status, 'completed');
  assert.deepEqual(row.body, { status: 'duplicate' });
  assert.equal(row.details.reason, 'checkout already saved');
});

test('endings-4a: already completed is skipped, 200, completed, not saved', async () => {
  const v = validate({ completed: true });
  const row = await run('already-completed.js', { input: v, v });
  common(row);
  assert.equal(row.outcome, 'skipped');
  assert.equal(row.status_code, 200);
  assert.equal(row.event_status, 'completed');
  assert.deepEqual(row.body, { status: 'already_completed' });
  assert.equal(row.details.cart_row_id, null);
});

test('endings-4a: invalid checkout is rejected, 400, failed, errors listed', async () => {
  const v = validate({ ok: false, errors: ['The checkout has no line items'] });
  const row = await run('invalid-checkout.js', { input: v, v });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.status_code, 400);
  assert.equal(row.event_row_id, 77);
  assert.equal(row.event_status, 'failed');
  assert.deepEqual(row.body, { status: 'invalid', errors: ['The checkout has no line items'] });
  assert.equal(row.error_message, 'Invalid checkout: The checkout has no line items');
});

test('endings-4a: bad signature is rejected, 401, never recorded', async () => {
  const g = guard({ verdict: 'rejected', reason: 'HMAC signature does not match', event_row_id: null });
  const row = await run('rejected.js', { input: g, g });
  common(row);
  assert.equal(row.outcome, 'rejected');
  assert.equal(row.status_code, 401);
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.deepEqual(row.body, { status: 'rejected', reason: 'HMAC signature does not match' });
});

test('endings-4a: db failure is error, 500, failed, reason in the message', async () => {
  const row = await run('db-failure.js', { input: { error: 'connection refused' } });
  common(row);
  assert.equal(row.outcome, 'error');
  assert.equal(row.status_code, 500);
  assert.equal(row.event_status, 'failed');
  assert.equal(row.error_message, 'Saving the cart failed: connection refused');
  assert.deepEqual(row.body, { status: 'error', reason: 'Cart could not be stored; please retry' });
});
