'use strict';
// Tests for code-nodes/module-7-business-report/03-build-report-facts.js
//   node --test "tests/module-7/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-7-business-report/03-build-report-facts.js';
const period = {
  report_type: 'daily', label: '2 Dec 2026',
  period_start: '2026-12-01T18:30:00.000Z', period_end: '2026-12-02T18:30:00.000Z',
  prev_start: '2026-11-30T18:30:00.000Z', prev_end: '2026-12-01T18:30:00.000Z',
};
const zero = { orders: 0, completed: 0, pending: 0, cancelled: 0, sales: 0, aov: null, returns: 0,
  refund_amount: 0, carts: 0, carts_recoverable: 0, support: 0, escalated: 0 };

function metrics(cur = {}, prev = {}, extra = {}) {
  return {
    current: { ...zero, orders: 5, completed: 3, pending: 1, cancelled: 1, sales: 900, aov: 225,
      returns: 2, refund_amount: 250, carts: 2, carts_recoverable: 1, support: 4, escalated: 1, ...cur },
    previous: { ...zero, orders: 4, completed: 4, sales: 1200, aov: 300, carts: 1, support: 4, escalated: 1, ...prev },
    inventory: {
      out_of_stock: [{ title: 'Bluetooth Earbuds Pro', sku: 'EAR-1' }, { title: 'Insulated Water Bottle 1L', sku: 'BOT-1' }],
      low_stock: [{ title: 'Running Shoes', sku: 'SHO-1', qty: 2, threshold: 5 }],
    },
    data_quality: { orders_without_customer: 1, refunds_without_amount: 0 },
    store: { name: 'Mock Store', support_email: 'support@mock-store.local' },
    owner_email: 'owner@mock-store.local',
    ...extra,
  };
}
const run = (m, env = {}) => runCodeNode(FILE, {
  input: [{ metrics: m }], env, nodes: { 'Set report period': { json: period } },
}).then((out) => out[0]);

test('change: up', async () => {
  const f = await run(metrics());
  assert.deepEqual(f.changes.orders, { now: 5, before: 4, diff: 1, pct: 25, direction: 'up' });
});

test('change: down', async () => {
  const f = await run(metrics());
  assert.deepEqual(f.changes.sales, { now: 900, before: 1200, diff: -300, pct: -25, direction: 'down' });
});

test('change: previous 0', async () => {
  const f = await run(metrics());
  assert.equal(f.changes.returns.direction, 'new');
  assert.equal(f.changes.returns.pct, null);
  for (const bad of ['Infinity', 'NaN', 'null%']) {
    assert.ok(!JSON.stringify(f).includes(bad), `output contains ${bad}`);
    assert.ok(!f.ai_facts.includes(bad), `ai_facts contains ${bad}`);
  }
});

test('change: both 0', async () => {
  const f = await run(metrics({ pending: 0 }, { pending: 0 }));
  assert.equal(f.changes.pending.direction, 'same');
  assert.equal(f.changes.pending.pct, null);
  assert.equal(f.changes.pending.diff, 0);
});

test('change: pct rounded to 1 decimal', async () => {
  const f = await run(metrics({ orders: 4 }, { orders: 3 }));
  assert.equal(f.changes.orders.pct, 33.3);
});

test('aov null (no orders)', async () => {
  const f = await run(metrics({ ...zero }, { ...zero }));
  assert.ok(['same', 'new'].includes(f.changes.aov.direction));
  assert.equal(f.changes.aov.pct, null);
  assert.match(f.ai_facts, /no orders/i);
  assert.ok(!JSON.stringify(f).includes('NaN'));
});

test('metrics given as a JSON string are parsed', async () => {
  const f = await run(JSON.stringify(metrics()));
  assert.equal(f.changes.orders.now, 5);
});

test('ai_facts direction words', async () => {
  const f = await run(metrics());
  const salesLine = f.ai_facts.split('\n').find((l) => l.startsWith('Sales'));
  assert.match(salesLine, /lower than the previous day/);
  const ordersLine = f.ai_facts.split('\n').find((l) => l.startsWith('Orders'));
  assert.match(ordersLine, /higher than the previous day/);
  assert.ok(f.ai_facts.includes('Bluetooth Earbuds Pro'));
  assert.ok(f.ai_facts.includes('Insulated Water Bottle 1L'));
  assert.match(f.ai_facts, /Recoverable abandoned checkouts: 1/);
  assert.match(f.ai_facts, /escalated to a person: 1/);
  assert.match(f.ai_facts, /Incomplete records: 1 order without a customer/);
});

test('ai_facts says week for a weekly report', async () => {
  const out = await runCodeNode(FILE, {
    input: [{ metrics: metrics() }],
    nodes: { 'Set report period': { json: { ...period, report_type: 'weekly' } } },
  });
  assert.match(out[0].ai_facts, /lower than the previous week/);
});

test('attention_titles lists out-of-stock and low-stock titles', async () => {
  const f = await run(metrics());
  assert.deepEqual(f.attention_titles, ['Bluetooth Earbuds Pro', 'Insulated Water Bottle 1L', 'Running Shoes']);
});

test('period and metrics are passed through', async () => {
  const f = await run(metrics());
  assert.equal(f.period.label, '2 Dec 2026');
  assert.equal(f.metrics.owner_email, 'owner@mock-store.local');
});

test('is_simulated follows APP_MODE', async () => {
  assert.equal((await run(metrics(), {})).is_simulated, true);
  assert.equal((await run(metrics(), { APP_MODE: 'mock' })).is_simulated, true);
  assert.equal((await run(metrics(), { APP_MODE: 'live' })).is_simulated, false);
});
