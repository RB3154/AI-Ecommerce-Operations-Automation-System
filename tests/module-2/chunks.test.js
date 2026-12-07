'use strict';
// Tests for code-nodes/module-2a-build-knowledge-base/02-build-chunks.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-2a-build-knowledge-base/02-build-chunks.js';
const policy = {
  kind: 'policy', slug: 'returns', category: 'returns', title: 'Return Policy',
  content: '## Return window\nThis is demo text. Returns within 30 days.\n\n## Condition\nUnused items only.\n\n## Empty one\n\n## How to start\nContact support.',
};
const product = {
  kind: 'product', shopify_product_id: 8000000001, title: 'AuraSound Wireless Headphones', category: 'Audio',
  description: 'Over-ear Bluetooth headphones with active noise cancellation.',
  specs: { connectivity: 'Bluetooth 5.3', battery_hours: 30, noise_cancellation: 'Active (ANC)' },
  tags: ['headphones', 'wireless'],
};
const run = (rows) => runCodeNode(FILE, { input: rows });

test('chunks: one chunk per non-empty ## section of a policy', async () => {
  const out = await run([policy]);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((c) => c.chunk_id), ['policy:returns:1', 'policy:returns:2', 'policy:returns:3']);
  assert.ok(out[0].text.startsWith('Return Policy · Return window\n'), out[0].text);
  assert.match(out[0].text, /Returns within 30 days\./);
  assert.ok(out.every((c) => c.source_type === 'policy' && c.slug === 'returns' && c.product_id === null));
});

test('chunks: one chunk per product with title, category, description, specs and tags', async () => {
  const [c] = await run([product]);
  assert.equal(c.chunk_id, 'product:8000000001');
  assert.equal(c.source_type, 'product');
  assert.equal(c.product_id, 8000000001);
  assert.equal(c.slug, null);
  assert.equal(c.title, 'AuraSound Wireless Headphones');
  assert.match(c.text, /^AuraSound Wireless Headphones \(Audio\)\n/);
  assert.match(c.text, /active noise cancellation/);
  assert.match(c.text, /^- battery hours: 30$/m);
  assert.match(c.text, /^- connectivity: Bluetooth 5\.3$/m);
  assert.match(c.text, /Tags: headphones, wireless/);
});

test('chunks: no price or stock words ever end up in a chunk', async () => {
  const out = await run([policy, { ...product, price: 3999, inventory_quantity: 5 }]);
  for (const c of out) {
    assert.doesNotMatch(c.text, /₹|3999|in stock|out of stock|inventory/i, c.chunk_id);
  }
});

test('chunks: chunk ids are unique across all sources', async () => {
  const out = await run([policy, product, { ...product, shopify_product_id: 8000000002, title: 'Other' }]);
  assert.equal(new Set(out.map((c) => c.chunk_id)).size, out.length);
});

test('chunks: accepts rows as the Postgres node returns them ({ source: {...} })', async () => {
  const out = await run([{ source: policy }, { source: product }]);
  assert.equal(out.length, 4);
  assert.equal(out[3].chunk_id, 'product:8000000001');
});
