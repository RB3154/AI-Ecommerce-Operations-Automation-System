'use strict';
// Tests for code-nodes/module-5-product-recommendations/11-build-reply.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');
const { P } = require('./fixtures');

const FILE = 'code-nodes/module-5-product-recommendations/11-build-reply.js';
const pick = (c, reason, src = 'ai') => ({ candidate: c, reason, reason_source: src });
const near = { ...P.trail, price: 2599, stock: 5 };            // ₹99 over a 2500 budget, low stock
const run = async ({ picks = [pick(P.lite, 'Light and built for the road.'), pick(P.sneakers, 'Comfortable for easy days.')],
  result = 'answered', intro = 'These suit road running well.', problems = [], budget = 2500, oos = [], ranking = 'ok' } = {}) =>
  (await runCodeNode(FILE, {
    nodes: {
      'Check picks': { json: { result, intro, intro_source: 'ai', picks, problems } },
      'Find matching products': { json: { out_of_stock_matches: oos } },
      'Clean preferences': { json: { prefs: { budget_max: budget } } },
      'Pick top 5': { json: { ranking } },
    },
  }))[0];

test('reply: prices, availability and URLs come from the candidates', async () => {
  const out = await run();
  assert.equal(out.body.status, 'answered');
  assert.equal(out.body.simulated, true);
  assert.deepEqual(out.body.recommendations[0], {
    title: 'Stride Lite Running Shoes', category: 'Footwear', price: 2499, currency: 'INR', availability: 'In stock',
    url: P.lite.url, reason: 'Light and built for the road.', over_budget_by: null,
  });
  assert.equal(out.body.message, 'These suit road running well.\n'
    + '- Stride Lite Running Shoes, ₹2,499 (In stock): Light and built for the road.\n'
    + '- Everyday Sneakers, ₹1,999 (In stock): Comfortable for easy days.');
  assert.equal(out.body.out_of_stock_note, null);
});

test('reply: stock at or under the low-stock threshold says "Only N left"', async () => {
  const out = await run({ picks: [pick({ ...P.lite, stock: 10 }, 'Light.')] });
  assert.equal(out.body.recommendations[0].availability, 'Only 10 left');
});

test('reply: an over-budget pick is labelled with the difference worked out by code', async () => {
  const out = await run({ picks: [pick(P.lite, 'Light.'), pick(near, 'Grips well on trails.')] });
  assert.equal(out.body.recommendations[1].over_budget_by, 99);
  assert.ok(out.body.message.includes('- Trail Running Shoes, ₹2,599, ₹99 over your budget (Only 5 left): Grips well on trails.'));
});

test('reply: only over-budget picks → "Nothing fits your budget" opening instead of the intro', async () => {
  const out = await run({ picks: [pick(near, 'Grips well on trails.')] });
  assert.ok(out.body.message.startsWith('Nothing fits your budget of ₹2,500 exactly, but this is close:\n- Trail Running Shoes'));
  assert.ok(!out.body.message.includes('These suit road running well.'));
});

test('reply: without a budget nothing is labelled', async () => {
  const out = await run({ budget: null, picks: [pick({ ...P.trail, over_budget: false }, 'Grips.')] });
  assert.equal(out.body.recommendations[0].over_budget_by, null);
  assert.ok(!out.body.message.includes('over your budget'));
});

test('reply: out-of-stock matches give a note at the end of the message', async () => {
  const out = await run({ oos: ['Portable Bluetooth Speaker'] });
  assert.equal(out.body.out_of_stock_note, 'Portable Bluetooth Speaker would fit but is out of stock right now.');
  assert.ok(out.body.message.endsWith('\nPortable Bluetooth Speaker would fit but is out of stock right now.'));
});

test('reply: fallback keeps status fallback', async () => {
  assert.equal((await run({ result: 'fallback' })).body.status, 'fallback');
});

test('reply: degraded ranking adds ranking_degraded to the problems, reply status stays answered', async () => {
  const out = await run({ ranking: 'degraded', problems: ['reason A replaced: contains a number'] });
  assert.equal(out.body.status, 'answered');
  assert.equal(out.ranking, 'degraded');
  assert.deepEqual(out.problems, ['reason A replaced: contains a number', 'ranking_degraded']);
});

test('reply: every number in the message is an SQL price, a stock count, the budget or a difference', async () => {
  const out = await run({ picks: [pick(P.lite, 'Light.'), pick(near, 'Grips.')] });
  const nums = (out.body.message.match(/\d[\d,]*/g) || []).map((n) => Number(n.replace(/,/g, '')));
  assert.deepEqual(nums, [2499, 2599, 99, 5]);
});
