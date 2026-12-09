'use strict';
// Tests for code-nodes/module-5-product-recommendations/08-pick-top.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');
const { P, SETTINGS, qdrant } = require('./fixtures');

const FILE = 'code-nodes/module-5-product-recommendations/08-pick-top.js';
const run = async (input, candidates) => (await runCodeNode(FILE, {
  input: [input],
  nodes: { 'Find matching products': { json: { settings: SETTINGS, candidates } } },
}))[0];
const names = (out) => out.top.map((c) => c.title);

test('pick-top: sorts by Qdrant score and gives refs A, B, C ...', async () => {
  const out = await run(qdrant([[P.lite, 0.71], [P.sneakers, 0.42]]), [P.sneakers, P.lite]);
  assert.equal(out.ranking, 'ok');
  assert.deepEqual(names(out), ['Stride Lite Running Shoes', 'Everyday Sneakers']);
  assert.deepEqual(out.top.map((c) => [c.ref, c.score]), [['A', 0.71], ['B', 0.42]]);
  assert.equal(out.top[0].price, 2499);            // the candidate's SQL fields are kept
});

test('pick-top: at most 5 products', async () => {
  const all = [P.socks, P.bands, P.mat, P.sneakers, P.lite, P.trail];
  const out = await run(qdrant(all.map((p, i) => [p, 0.9 - i / 10])), all);
  assert.equal(out.top.length, 5);
  assert.deepEqual(out.top.map((c) => c.ref), ['A', 'B', 'C', 'D', 'E']);
});

test('pick-top: an over-budget product ranked 4th is dropped', async () => {
  const c = [P.socks, P.bands, P.mat, P.trail];
  const out = await run(qdrant([[P.socks, 0.9], [P.bands, 0.8], [P.mat, 0.7], [P.trail, 0.6]]), c);
  assert.deepEqual(names(out), ['Running Socks (3-pack)', 'Resistance Bands Set', 'Yoga Mat (6mm)']);
});

test('pick-top: an over-budget product ranked 2nd is kept, flagged over_budget', async () => {
  const c = [P.sneakers, P.lite, P.trail];
  const out = await run(qdrant([[P.lite, 0.9], [P.trail, 0.8], [P.sneakers, 0.5]]), c);
  assert.deepEqual(names(out), ['Stride Lite Running Shoes', 'Trail Running Shoes', 'Everyday Sneakers']);
  assert.equal(out.top[1].over_budget, true);
});

test('pick-top: a product missing from Qdrant goes last, not lost', async () => {
  const out = await run(qdrant([[P.lite, 0.7]]), [P.sneakers, P.lite]);
  assert.deepEqual(names(out), ['Stride Lite Running Shoes', 'Everyday Sneakers']);
  assert.equal(out.top[1].score, null);
});

test('pick-top: Qdrant error → degraded, SQL order, over-budget dropped when 3 fit the budget', async () => {
  const c = [P.socks, P.bands, P.mat, P.trail];
  const out = await run({ error: { message: 'connect ECONNREFUSED qdrant:6333' } }, c);
  assert.equal(out.ranking, 'degraded');
  assert.deepEqual(names(out), ['Running Socks (3-pack)', 'Resistance Bands Set', 'Yoga Mat (6mm)']);
  assert.deepEqual(out.top.map((x) => x.score), [null, null, null]);
});

test('pick-top: degraded keeps over-budget products when fewer than 3 fit the budget', async () => {
  const out = await run({ error: 'Embedding failed' }, [P.sneakers, P.lite, P.trail, P.max]);
  assert.deepEqual(names(out), ['Everyday Sneakers', 'Stride Lite Running Shoes', 'Trail Running Shoes', 'Stride Max Cushion Running Shoes']);
});

test('pick-top: an empty Qdrant answer counts as degraded', async () => {
  assert.equal((await run(qdrant([]), [P.sneakers])).ranking, 'degraded');
});
