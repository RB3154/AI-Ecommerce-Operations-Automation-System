'use strict';
// Tests for code-nodes/module-7-business-report/07-build-email.js
//   node --test "tests/module-7/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-7-business-report/07-build-email.js';
const KEYS = ['orders', 'completed', 'pending', 'sales', 'aov', 'returns', 'refund_amount', 'carts', 'support', 'escalated'];
const c = (now, before, direction, pct = null) => ({ now, before, diff: now === null || before === null ? null : now - before, pct, direction });

function facts(over = {}) {
  const changes = {
    orders: c(25, 20, 'up', 25), completed: c(20, 20, 'same'), pending: c(4, 0, 'new'), sales: c(54210, 60000, 'down', -9.7),
    aov: c(2168.4, 3000, 'down', -27.7), returns: c(2, 0, 'new'), refund_amount: c(250, 0, 'new'), carts: c(3, 2, 'up', 50),
    support: c(4, 4, 'same'), escalated: c(1, 0, 'new'),
  };
  return {
    period: { report_type: 'daily', label: '2 Dec 2026', period_start: '2026-12-01T18:30:00.000Z' },
    metrics: {
      current: { orders: 25, cancelled: 1, carts_recoverable: 2, escalated: 1 },
      inventory: {
        out_of_stock: [{ title: 'Bluetooth Earbuds Pro', sku: 'E1' }, { title: 'Insulated Water Bottle 1L', sku: 'B1' }, { title: 'Yoga Mat', sku: 'Y1' }],
        low_stock: [{ title: 'Running Shoes', sku: 'S1', qty: 2, threshold: 5 }],
      },
      data_quality: { orders_without_customer: 0, refunds_without_amount: 0 },
      store: { name: 'Mock Store', support_email: 'support@mock-store.local' },
      owner_email: 'owner@mock-store.local',
    },
    changes,
    attention_titles: [],
    is_simulated: true,
    ...over,
  };
}
const SUMMARY = { summary: 'Sales were lower than the previous day.', ai_status: 'generated', ai_problems: [] };
const build = (f = facts(), s = SUMMARY) => runCodeNode(FILE, {
  input: [{ id: 42 }],
  nodes: { 'Build report facts': { json: f }, 'Check AI summary (or fallback)': { json: s } },
}).then((o) => o[0]);
const row = (html, key) => (html.match(new RegExp(`<tr data-metric="${key}">.*?</tr>`, 's')) || [''])[0];

test('email: subject', async () => {
  assert.equal((await build()).subject, 'Daily operations report: 2 Dec 2026 (SIMULATED)');
  const weekly = facts({ period: { report_type: 'weekly', label: '30 Nov – 6 Dec 2026' }, is_simulated: false });
  assert.equal((await build(weekly)).subject, 'Weekly operations report: 30 Nov – 6 Dec 2026');
});

test('email: table', async () => {
  const e = await build();
  for (const k of KEYS) assert.ok(row(e.html, k), `missing row ${k}`);
  assert.match(e.html, /This period/);
  assert.match(e.html, /Previous/);
  assert.match(e.html, /Change/);
  assert.ok(row(e.html, 'sales').includes('₹54,210.00'));
  assert.ok(row(e.html, 'sales').includes('₹60,000.00'));
  assert.ok(row(e.html, 'sales').includes('-9.7%'));
  assert.ok(row(e.html, 'orders').includes('+25%'));
  assert.ok(row(e.html, 'returns').includes('new'));
  assert.ok(row(e.html, 'support').includes('no change'));
});

test('email: null aov shows a dash', async () => {
  const f = facts();
  f.changes.aov = c(null, 3000, 'down');
  const r = row((await build(f)).html, 'aov');
  assert.ok(r.includes('–'));
  assert.ok(!r.includes('null') && !r.includes('NaN'));
});

test('email: escapes html', async () => {
  const f = facts();
  f.metrics.store.name = 'A&B <Shop>';
  f.metrics.inventory.out_of_stock = [{ title: 'Bottle "1L"', sku: 'B1' }];
  const e = await build(f, { ...SUMMARY, summary: 'Bottle "1L" <b>sold out</b>.' });
  assert.ok(e.html.includes('A&amp;B &lt;Shop&gt;'));
  assert.ok(e.html.includes('Bottle &quot;1L&quot;'));
  assert.ok(!e.html.includes('<Shop>'));
  assert.ok(!e.html.includes('<b>sold out</b>'));
});

test('email: ai label', async () => {
  assert.match((await build()).html, /written by AI, checked/);
  const std = await build(facts(), { summary: 'Plain.', ai_status: 'fallback_ai_disabled', ai_problems: [] });
  assert.match(std.html, /standard text/);
  assert.doesNotMatch(std.html, /written by AI/);
});

test('email: data quality', async () => {
  assert.doesNotMatch((await build()).html, /Incomplete records/);
  const f = facts();
  f.metrics.data_quality = { orders_without_customer: 1, refunds_without_amount: 1 };
  const e = await build(f);
  assert.match(e.html, /Incomplete records/);
  assert.match(e.html, /1 order without a customer/);
  assert.match(e.html, /1 refund without an amount/);
});

test('email: empty period', async () => {
  const f = facts();
  f.metrics.current = { orders: 0, cancelled: 0, carts_recoverable: 0, escalated: 0 };
  f.changes.orders = c(0, 20, 'down', -100);
  const e = await build(f);
  assert.match(e.html, /No orders in this period/);
  assert.match(e.text, /No orders in this period/);
});

test('email: to/from and report id', async () => {
  const e = await build();
  assert.equal(e.to, 'owner@mock-store.local');
  assert.equal(e.from, '"Mock Store" <support@mock-store.local>');
  assert.match(e.html, /Report #42/);
});

test('email: from strips quotes and line breaks from the store name', async () => {
  const f = facts();
  f.metrics.store.name = 'Evil "Store"\r\nBcc: x@y.z';
  const e = await build(f);
  assert.ok(!/[\r\n]/.test(e.from) && !/[\r\n]/.test(e.subject));
  assert.equal(e.from, '"Evil Store Bcc: x@y.z" <support@mock-store.local>');
});

test('slack_text', async () => {
  const e = await build();
  assert.equal(e.slack_text, '📊 Daily report (2 Dec 2026) emailed: 25 orders · ₹54,210.00 sales · 3 out of stock  (SIMULATED)');
  const live = await build(facts({ is_simulated: false }));
  assert.ok(!live.slack_text.includes('SIMULATED'));
});

test('text has no html tags', async () => {
  const e = await build();
  assert.ok(!/<[a-z/][^>]*>/i.test(e.text), e.text);
  assert.match(e.text, /Sales: ₹54,210\.00/);
  assert.match(e.text, /Bluetooth Earbuds Pro/);
});
