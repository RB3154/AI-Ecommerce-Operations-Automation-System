'use strict';
// Unit tests for SUB · Error Handler Code nodes (code-nodes/sub-error-handler/), run outside n8n.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DESCRIBE = 'code-nodes/sub-error-handler/01-describe-crash.js';
const ALERT = 'code-nodes/sub-error-handler/03-build-alert.js';
const SWEEP = 'code-nodes/sub-error-handler/05-sweep-alert.js';
const ENV = { APP_MODE: 'mock' };

const crash = (over = {}) => ({
  execution: { id: '812', url: 'http://localhost:5679/workflow/m4aCartReceived1/executions/812', mode: 'webhook',
    lastNodeExecuted: 'Save cart', error: { message: 'boom', stack: 'Error: boom\n at x' }, ...over },
  workflow: { id: 'm4aCartReceived1', name: 'Module 4a · Cart received' },
});
const describe = async (item) => (await runCodeNode(DESCRIBE, { input: [item], env: ENV }))[0];

test('describe: maps a known workflow id to its log name', async () => {
  const d = await describe(crash());
  assert.equal(d.workflow_name, 'cart-received');
  assert.equal(d.n8n_workflow_id, 'm4aCartReceived1');
  assert.equal(d.n8n_workflow_name, 'Module 4a · Cart received');
  assert.equal(d.execution_reference, '812');
  assert.equal(d.failed_node, 'Save cart');
  assert.equal(d.error_message, 'boom');
  assert.equal(d.is_trigger_failure, false);
  assert.equal(d.is_simulated, true);
});

test('describe: every one of the 11 modules has its log name', async () => {
  const map = {
    BXXFRoAGW2ISqNjw: 'order-management', m2aKnowledgeBas1: 'knowledge-base', m2bSupportFlow01: 'customer-support',
    m3aReturnsFlow01: 'return-requests', m3bRefundDecide1: 'refund-decision', m4aCartReceived1: 'cart-received',
    m4bCartRecover01: 'cart-recovery', m5RecommendFlw01: 'product-recommendations', '7utvIInyxWOTKjfS': 'inventory-update',
    '8Fo5Dhrh85jF2IyT': 'daily-inventory-report', m7BizReportFlow1: 'business-report',
  };
  for (const [id, name] of Object.entries(map)) {
    const d = await describe({ ...crash(), workflow: { id, name: 'x' } });
    assert.equal(d.workflow_name, name, id);
  }
});

test('describe: an unknown workflow falls back to its n8n name', async () => {
  const d = await describe({ ...crash(), workflow: { id: 'zzz', name: 'Scratch' } });
  assert.equal(d.workflow_name, 'Scratch');
});

test('describe: a trigger failure (no execution) still describes the crash', async () => {
  const d = await describe({ trigger: { error: { message: 'Webhook could not start' } },
    workflow: { id: 'BXXFRoAGW2ISqNjw', name: 'Module 1 · Order Management' } });
  assert.equal(d.workflow_name, 'order-management');
  assert.equal(d.execution_reference, null);
  assert.equal(d.failed_node, null);
  assert.equal(d.is_trigger_failure, true);
  assert.equal(d.error_message, 'Webhook could not start');
});

test('describe: masks emails and caps the message at 300 characters', async () => {
  const d = await describe(crash({ error: { message: `duplicate key for tara.bose@example.org ${'x'.repeat(400)}` } }));
  assert.match(d.error_message, /t\*\*\*@example\.org/);
  assert.doesNotMatch(d.error_message, /tara\.bose/);
  assert.ok(d.error_message.length <= 300);
});

test('describe: a missing message becomes "Unknown error"', async () => {
  const d = await describe(crash({ error: {} }));
  assert.equal(d.error_message, 'Unknown error');
});

test('describe: live mode is not simulated', async () => {
  const [d] = await runCodeNode(DESCRIBE, { input: [crash()], env: { APP_MODE: 'live' } });
  assert.equal(d.is_simulated, false);
});

const base = { workflow_name: 'cart-received', failed_node: 'Save cart', error_message: 'boom',
  execution_reference: '812', is_trigger_failure: false };
const alert = async (item) => (await runCodeNode(ALERT, { input: [item] }))[0].text;

test('alert: a released ticket says a retry or re-send will go through, and to check follow-ups', async () => {
  assert.equal(await alert({ ...base, log_id: 5, events_released: 1 }),
    '⚠️ cart-received crashed at "Save cart": boom (execution 812). The Shopify ticket was released, so a retry or re-send of this delivery will be processed. If the run had already saved the data, check that its follow-up steps (email, Slack) ran.');
});

test('alert: nothing released ends after the execution number', async () => {
  assert.equal(await alert({ ...base, log_id: 5, events_released: 0 }),
    '⚠️ cart-received crashed at "Save cart": boom (execution 812).');
});

test('alert: the log write failed and the alert still says so', async () => {
  assert.equal(await alert({ ...base, error: 'connect ECONNREFUSED' }),
    '⚠️ cart-received crashed at "Save cart": boom (execution 812). Could not write the log row.');
});

test('alert: a trigger failure', async () => {
  assert.equal(await alert({ ...base, failed_node: null, execution_reference: null, is_trigger_failure: true,
    error_message: 'Webhook could not start', log_id: 6, events_released: 0 }),
  '⚠️ cart-received: the trigger failed: Webhook could not start.');
});

module.exports = { SWEEP, ENV };

const sweep = async (row) => (await runCodeNode(SWEEP, { input: [row], env: ENV }))[0];

test('sweep alert: nothing released is skipped', async () => {
  assert.deepEqual(await sweep({ released: 0, event_types: [] }), { skip: true });
});

test('sweep alert: released tickets give a log entry and a Slack text', async () => {
  const s = await sweep({ released: 2, event_types: ['checkouts/create', 'orders/create'] });
  assert.equal(s.skip, false);
  assert.equal(s.workflow_name, 'error-handler');
  assert.equal(s.event_type, 'processed_events/sweep');
  assert.equal(s.execution_status, 'failed');
  assert.equal(s.error_message, 'Released 2 Shopify deliveries stuck in processing over 20 minutes (checkouts/create, orders/create)');
  assert.deepEqual(s.details, { released: 2, event_types: ['checkouts/create', 'orders/create'], is_simulated: true });
  assert.equal(s.text, '⚠️ Sweep: released 2 stuck Shopify deliveries (checkouts/create, orders/create), so Shopify\'s next retry will be processed.');
});

test('sweep alert: one delivery is singular', async () => {
  const s = await sweep({ released: 1, event_types: ['orders/create'] });
  assert.equal(s.text, '⚠️ Sweep: released 1 stuck Shopify delivery (orders/create), so Shopify\'s next retry will be processed.');
  assert.equal(s.error_message, 'Released 1 Shopify delivery stuck in processing over 20 minutes (orders/create)');
});

test('sweep alert: the log row carries this run\'s execution id', async () => {
  const [s] = await runCodeNode(SWEEP, { input: [{ released: 1, event_types: ['orders/create'] }], env: ENV, executionId: '950' });
  assert.equal(s.execution_reference, '950');
});

test('alert (fix L2): Slack control characters in the error text are neutralised', async () => {
  const text = await alert({ ...base, error_message: 'bad <!channel> & <http://evil.example|click>', log_id: 5, events_released: 0 });
  assert.equal(text, '⚠️ cart-received crashed at "Save cart": bad &lt;!channel&gt; &amp; &lt;http://evil.example|click&gt; (execution 812).');
});

test('alert (fix L2): the workflow and node names are neutralised too', async () => {
  const text = await alert({ ...base, workflow_name: 'A<b>', failed_node: 'N&<x>', log_id: 5, events_released: 0 });
  assert.equal(text, '⚠️ A&lt;b&gt; crashed at "N&amp;&lt;x&gt;": boom (execution 812).');
});
