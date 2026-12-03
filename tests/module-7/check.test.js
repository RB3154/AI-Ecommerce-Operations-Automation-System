'use strict';
// Tests for code-nodes/module-7-business-report/05-check-ai-summary.js
//   node --test "tests/module-7/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-7-business-report/05-check-ai-summary.js';
const ch = (now, before, direction) => ({ now, before, diff: now - before, pct: null, direction });
const facts = {
  period: { report_type: 'weekly', label: '30 Nov – 6 Dec 2026' },
  metrics: {
    current: { orders: 26, sales: 50000, aov: 2000, carts_recoverable: 1, escalated: 1, cancelled: 1 },
    inventory: {
      out_of_stock: [{ title: 'Bluetooth Earbuds Pro' }, { title: 'Insulated Water Bottle 1L' }],
      low_stock: [{ title: 'Running Shoes', qty: 2, threshold: 5 }],
    },
    data_quality: { orders_without_customer: 1, refunds_without_amount: 0 },
  },
  changes: {
    orders: ch(26, 15, 'up'), sales: ch(50000, 60000, 'down'), aov: ch(2000, 4000, 'down'),
    returns: ch(2, 0, 'new'), support: ch(4, 4, 'same'),
  },
  attention_titles: ['Bluetooth Earbuds Pro', 'Insulated Water Bottle 1L', 'Running Shoes'],
};
const NAMES = ' Bluetooth Earbuds Pro and Insulated Water Bottle 1L are sold out.';
const GOOD = 'Sales were lower than last week even though orders rose. Bluetooth Earbuds Pro and Insulated Water Bottle 1L are sold out. Several abandoned checkouts can still be recovered.';

const check = (ai, env = { AI_PROVIDER: 'groq' }, f = facts) =>
  runCodeNode(FILE, { input: [ai], env, nodes: { 'Build report facts': { json: f } } }).then((o) => o[0]);
async function rejected(text, problemPart) {
  const r = await check({ text });
  assert.equal(r.ai_status, 'fallback_failed_validation', `accepted: ${text}`);
  if (problemPart) assert.ok(r.ai_problems.some((p) => p.includes(problemPart)), `problems: ${r.ai_problems}`);
  return r;
}

test('check: good summary accepted', async () => {
  const r = await check({ text: GOOD });
  assert.equal(r.ai_status, 'generated', String(r.ai_problems));
  assert.equal(r.summary, GOOD);
  assert.deepEqual(r.ai_problems, []);
});

test('check: wrong direction', async () => {
  await rejected('Sales increased compared with last week and orders rose.' + NAMES, 'direction');
});

test('check: synonym wrong direction', async () => {
  await rejected('Sales climbed this week while orders also went up.' + NAMES, 'direction');
  await rejected('Sales were lower, but orders dipped as well.' + NAMES, 'direction');
  await rejected('Sales rose compared with last week, with more orders.' + NAMES, 'direction');
  await rejected('Sales were lower and orders fell too.' + NAMES, 'direction');
  await rejected('Sales were lower, while orders slipped.' + NAMES, 'direction');
});

test('check: unchanged metric described as moving', async () => {
  await rejected('Sales were lower while orders rose; support questions increased.' + NAMES, 'direction');
});

test('check: words that are not trends are ignored', async () => {
  const text = 'Sales were lower than last week while orders picked up. Follow up on the escalated support questions.' + NAMES;
  const r = await check({ text });
  assert.equal(r.ai_status, 'generated', String(r.ai_problems));
});

test('check: average order value is not mistaken for orders', async () => {
  const text = 'Orders rose, but sales and the average order value were lower.' + NAMES;
  const r = await check({ text });
  assert.equal(r.ai_status, 'generated', String(r.ai_problems));
});

test('check: number words', async () => {
  await rejected('Sales were lower while orders rose. Three products need attention.' + NAMES, 'words');
});

test('check: digits outside names', async () => {
  await rejected('Sales fell 20% while orders rose.' + NAMES, 'digits');
});

test('check: missing out-of-stock', async () => {
  await rejected('Sales were lower than last week even though orders rose. Bluetooth Earbuds Pro is sold out.', 'Insulated Water Bottle 1L');
});

test('check: money', async () => {
  await rejected('Sales were lower in ₹ terms while orders rose.' + NAMES, 'money');
});

test('check: ai disabled', async () => {
  const r = await check({}, { AI_PROVIDER: 'none' });
  assert.equal(r.ai_status, 'fallback_ai_disabled');
});

test('check: ai error', async () => {
  const r = await check({ error: { message: 'timeout' } });
  assert.equal(r.ai_status, 'fallback_ai_error');
  assert.ok(r.ai_problems[0].includes('timeout'));
});

test('fallback text', async () => {
  const r = await check({}, { AI_PROVIDER: 'none' });
  assert.ok(r.summary.startsWith('Sales were lower than the previous week.'), r.summary);
  assert.match(r.summary, /Orders were higher than the previous week\./);
  assert.ok(r.summary.includes('Bluetooth Earbuds Pro'));
  assert.ok(r.summary.includes('Insulated Water Bottle 1L'));
  assert.ok(r.summary.includes('Running Shoes'));
  let scrubbed = r.summary;
  for (const t of facts.attention_titles) scrubbed = scrubbed.split(t).join('');
  assert.ok(!/\d/.test(scrubbed), `digits in fallback: ${r.summary}`);
});

test('fallback text: no orders at all', async () => {
  const quiet = {
    ...facts,
    period: { report_type: 'daily' },
    metrics: { ...facts.metrics, current: { orders: 0, sales: 0, aov: null, carts_recoverable: 0, escalated: 0 },
      inventory: { out_of_stock: [], low_stock: [] }, data_quality: { orders_without_customer: 0, refunds_without_amount: 0 } },
    changes: { orders: ch(0, 0, 'same'), sales: ch(0, 0, 'same') },
    attention_titles: [],
  };
  const r = await check({}, { AI_PROVIDER: 'none' }, quiet);
  assert.match(r.summary, /no orders this day/i);
  assert.match(r.summary, /nothing else needs attention/i);
});

// Bug found in editor test 2 (27 Nov, 3 Dec 2026): 0 returns the day before and some now is direction 'new'.
// Saying returns went up is true (from none to some), so it must be accepted; saying they went down is still wrong.
test('check: "up" is accepted for a metric that is new (none before)', async () => {
  const r = await check({ text: 'Sales were lower than last week even though orders rose. Return requests increased.' + NAMES });
  assert.equal(r.ai_status, 'generated', String(r.ai_problems));
});

test('check: "down" is still rejected for a metric that is new', async () => {
  await rejected('Sales were lower than last week even though orders rose. Return requests fell.' + NAMES, 'wrong direction for returns: says down, facts say new');
});
