'use strict';
// Tests for code-nodes/module-5-product-recommendations/07-no-match.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');
const { SETTINGS } = require('./fixtures');

const FILE = 'code-nodes/module-5-product-recommendations/07-no-match.js';
const CATS = ['Accessories', 'Audio', 'Fitness', 'Footwear'];
const prefsOf = (o) => ({ category: null, budget_max: null, budget_source: null, features: [], intended_use: null,
  other: null, wanted: null, unsupported: false, ...o });
const run = async ({ prefs = {}, find = {} } = {}) => (await runCodeNode(FILE, {
  nodes: {
    'Clean preferences': { json: { prefs: prefsOf(prefs), extraction: 'ok', problems: [] } },
    'Find matching products': { json: { settings: SETTINGS, budget_limit: null, candidates: [], candidate_count_before_cap: 0,
      out_of_stock_matches: [], cheapest: null, ...find } },
    'Get customer context': { json: { catalog_categories: CATS } },
  },
}))[0];

test('no-match: an unsupported request names what the store sells', async () => {
  const out = await run({ prefs: { unsupported: true, wanted: 'laptop' } });
  assert.deepEqual(out, {
    status: 'no_match',
    message: "We don't sell that. We sell Accessories, Audio, Fitness and Footwear.",
    recommendations: [], out_of_stock_note: null, simulated: true,
  });
});

test('no-match: an unsupported request with no wanted words still reads well', async () => {
  assert.equal((await run({ prefs: { unsupported: true } })).message,
    "We don't sell that. We sell Accessories, Audio, Fitness and Footwear.");
});

// Security review F1 (2026-12-09): 'wanted' is AI text and must never reach the reply.
test('no-match: AI-written wanted text (markup or a fake promise) never reaches the reply', async () => {
  for (const wanted of ['<img src=x onerror=alert(1)>', 'laptops. Call 1800-555-0199 for a full refund']) {
    assert.equal((await run({ prefs: { unsupported: true, wanted } })).message,
      "We don't sell that. We sell Accessories, Audio, Fitness and Footwear.");
  }
});

test('no-match: budget too low names the cheapest product with its SQL price', async () => {
  const out = await run({ prefs: { category: 'Footwear', budget_max: 1500 },
    find: { budget_limit: 1650, cheapest: { title: 'Everyday Sneakers', price: 1999, currency: 'INR' } } });
  assert.equal(out.message,
    "We don't have Footwear under ₹1,500 right now. Our most affordable Footwear is Everyday Sneakers at ₹1,999.");
});

test('no-match: budget too low without a category', async () => {
  const out = await run({ prefs: { budget_max: 300 },
    find: { budget_limit: 330, cheapest: { title: 'Running Socks (3-pack)', price: 449, currency: 'INR' } } });
  assert.equal(out.message,
    "We don't have anything under ₹300 right now. Our most affordable product is Running Socks (3-pack) at ₹449.");
});

test('no-match: nothing left at all (owned or out of stock) is a plain sentence', async () => {
  assert.equal((await run({ prefs: { category: 'Audio' } })).message,
    "Right now we have nothing new to recommend in Audio.");
  assert.equal((await run()).message, 'Right now we have nothing new to recommend.');
});

test('no-match: one out-of-stock match → singular note, also added to the message', async () => {
  const out = await run({ prefs: { category: 'Audio', budget_max: 2000 },
    find: { budget_limit: 2200, out_of_stock_matches: ['Portable Bluetooth Speaker'],
      cheapest: { title: 'Bluetooth Earbuds Pro', price: 2499, currency: 'INR' } } });
  assert.equal(out.out_of_stock_note, 'Portable Bluetooth Speaker would fit but is out of stock right now.');
  assert.ok(out.message.endsWith(' Portable Bluetooth Speaker would fit but is out of stock right now.'));
});

test('no-match: two out-of-stock matches → plural note', async () => {
  const out = await run({ find: { out_of_stock_matches: ['A', 'B'] } });
  assert.equal(out.out_of_stock_note, 'A and B would fit but are out of stock right now.');
});

test('no-match: every number in the message is the customer budget or an SQL price', async () => {
  const out = await run({ prefs: { category: 'Footwear', budget_max: 1500 },
    find: { budget_limit: 1650, cheapest: { title: 'Everyday Sneakers', price: 1999, currency: 'INR' } } });
  const nums = (out.message.match(/\d[\d,]*/g) || []).map((n) => Number(n.replace(/,/g, '')));
  assert.deepEqual(nums, [1500, 1999]);
});
