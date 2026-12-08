'use strict';
// Tests for code-nodes/module-6b-daily-inventory-report/endings/*.js. 6b runs on a schedule: no webhook, so no
// reply fields and no delivery to mark. Both endings go straight to SUB · Finish run.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-6b-daily-inventory-report/endings/';
const run = (f, input, nodes = {}) => runCodeNode(DIR + f, { executionId: '700', input, nodes });

function common(row) {
  assert.equal(row.workflow_name, 'daily-inventory-report');
  assert.equal(row.event_type, 'schedule/daily');
  assert.equal(row.execution_reference, '700');
  assert.equal(row.event_row_id, null, 'a scheduled run has no webhook delivery');
  assert.equal(row.event_status, null);
  assert.equal('execution_status' in row, false, 'SUB · Finish run sets the status from outcome');
  assert.equal('status_code' in row, false, 'no webhook, no reply');
}

test('DB failure: error (Slack alert, then log), the reason readable in every error shape', async () => {
  const shapes = [
    [{ message: 'relation "products" does not exist' }, 'relation "products" does not exist'],
    [{ message: 'Connection lost', error: { description: 'socket hang up' } }, 'Connection lost: socket hang up'],
    [{ error: 'permission denied for table products' }, 'permission denied for table products'],
    [{}, 'unknown error'],
  ];
  for (const [input, reason] of shapes) {
    const [row] = await run('db-failure.js', [input]);
    common(row);
    assert.equal(row.outcome, 'error');
    assert.equal(row.error_message, 'Inventory snapshot query failed: ' + reason);
    assert.deepEqual(row.details, {});
  }
});

const facts = { is_simulated: true, report: { period_start: '2026-12-07T09:00:00+05:30', period_end: '2026-12-08T09:00:00+05:30',
  totals: { products: 8, out_of_stock: 1, low_stock: 2 }, out_of_stock: [{ sku: 'SPK-003' }], low_stock: [{ sku: 'AUD-001' }, { sku: 'AUD-EB-002' }], watch: [] } };
const summary = { summary: 'Stock is mostly healthy.', ai_status: 'generated', ai_problems: [] };
const nodes = { 'Build report facts': { json: facts }, 'Check AI summary (or fallback)': { json: summary } };

test('report sent: Slack fine → success, the report numbers kept in details', async () => {
  const [row] = await run('report-sent.js', [{ slack_ok: true, slack_error: null }], nodes);
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details.out_of_stock, ['SPK-003']);
  assert.deepEqual(row.details.low_stock, ['AUD-001', 'AUD-EB-002']);
  assert.equal(row.details.ai_status, 'generated');
  assert.equal(row.details.slack_ok, true);
});

test('report sent: Slack failed → partial (no alert: the numbers are still in the log row)', async () => {
  const [row] = await run('report-sent.js', [{ slack_ok: false, slack_error: 'channel_not_found' }], nodes);
  common(row);
  assert.equal(row.outcome, 'partial');
  assert.equal(row.error_message, 'Slack report failed: channel_not_found');
  assert.equal(row.details.slack_ok, false);
});
