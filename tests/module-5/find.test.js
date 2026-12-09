'use strict';
// Tests for code-nodes/module-5-product-recommendations/06-find-products.sql (real database, as ecommerce_app,
// rolled back). Params: $1 category ('' = any), $2 budget_max (NULL = none), $3 customer_id (NULL = guest).
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('../module-2/pg');

const FILE = 'code-nodes/module-5-product-recommendations/06-find-products.sql';
const who = (email) => ({ sql: `(SELECT id FROM customers WHERE email = '${email}')` });
const run = (category, budget, customer = null, setup = '') =>
  queryFile(FILE, { params: [category, budget, customer], setup })[0];
const titles = (row) => row.candidates.map((c) => c.title);
const setSetting = (k, v) => `UPDATE settings SET value = jsonb_set(value, '{${k}}', '${v}') WHERE key = 'recommendations';`;
const setPrice = (title, price) => `UPDATE products SET price = ${price} WHERE title = '${title}';`;

test('find: Footwear under 2500 → Everyday Sneakers and Stride Lite, none over budget (next is 3799 > 2750)', () => {
  const row = run('Footwear', 2500);
  assert.deepEqual(titles(row), ['Everyday Sneakers', 'Stride Lite Running Shoes']);
  assert.deepEqual(row.candidates.map((c) => c.over_budget), [false, false]);
  assert.equal(row.budget_limit, 2750);
  assert.deepEqual(row.settings, { over_budget_percent: 10, max_over_budget_picks: 1, max_candidates: 500 });
});

test('find: a candidate carries exactly the fields the later nodes use', () => {
  const c = run('Footwear', 2500).candidates[1];
  assert.deepEqual(Object.keys(c).sort(), ['category', 'currency', 'id', 'low_stock_threshold', 'over_budget', 'price',
    'shopify_product_id', 'specs', 'stock', 'tags', 'title', 'url'].sort());
  assert.equal(c.price, 2499);
  assert.equal(c.currency, 'INR');
  assert.equal(c.stock, 25);
  assert.equal(c.low_stock_threshold, 10);            // no own threshold → the store default
  assert.equal(c.url, 'https://mock-store.local/products/stride-lite-running-shoes');
  assert.ok(Array.isArray(c.tags) && c.tags.includes('running'));
});

test('find: exactly +10% is included, marked over_budget, and listed after the within-budget ones', () => {
  const row = run('Footwear', 2500, null, setPrice('Trail Running Shoes', 2750));
  assert.deepEqual(titles(row), ['Everyday Sneakers', 'Stride Lite Running Shoes', 'Trail Running Shoes']);
  assert.equal(row.candidates[2].over_budget, true);
});

test('find: just above +10% is excluded', () => {
  assert.equal(titles(run('Footwear', 2500, null, setPrice('Trail Running Shoes', 2750.01))).includes('Trail Running Shoes'), false);
});

test('find: over_budget_percent 0 makes the budget strict', () => {
  const row = run('Footwear', 2500, null, setPrice('Trail Running Shoes', 2600) + setSetting('over_budget_percent', 0));
  assert.equal(row.budget_limit, 2500);
  assert.equal(titles(row).includes('Trail Running Shoes'), false);
});

test('find: out-of-stock products are not candidates but are listed as out-of-stock matches', () => {
  const row = run('Audio', 2000);          // limit 2200: only the speaker (1799) fits, and it has 0 stock
  assert.deepEqual(row.candidates, []);
  assert.deepEqual(row.out_of_stock_matches, ['Portable Bluetooth Speaker']);
  assert.deepEqual(row.cheapest, { title: 'Bluetooth Earbuds Pro', price: 2499, currency: 'INR' });
});

test('find: products the customer already owns are excluded', () => {
  assert.deepEqual(titles(run('Audio', null, who('vikram.singh@example.com'))), ['Bluetooth Earbuds Pro', 'Studio Monitor Headphones']);
});

test('find: refunded order not owned (Kavya still gets Stride Lite, not the shoes she kept)', () => {
  const t = titles(run('Footwear', null, who('kavya.reddy@example.com')));
  assert.equal(t.includes('Stride Lite Running Shoes'), true);
  assert.equal(t.includes('Stride Max Cushion Running Shoes'), false);
  assert.equal(t.includes('Everyday Sneakers'), false);
});

test('find: a partially refunded order still counts as owned', () => {
  const setup = `UPDATE orders SET payment_status = 'partially_refunded'
                 WHERE customer_id = (SELECT id FROM customers WHERE email = 'vikram.singh@example.com') AND payment_status = 'paid';`;
  assert.equal(titles(run('Audio', null, who('vikram.singh@example.com'), setup)).includes('AuraSound Wireless Headphones'), false);
});

test('find: max_candidates caps the list and the count before the cap is kept', () => {
  const row = run('', null, null, setSetting('max_candidates', 2));
  assert.equal(row.candidates.length, 2);
  assert.equal(row.candidate_count_before_cap, 13);   // 15 active, 2 out of stock
});

test('find: no category and no budget → every in-stock product, cheapest first', () => {
  const row = run('', null);
  assert.equal(row.candidates.length, 13);
  assert.equal(row.budget_limit, null);
  assert.equal(row.candidates[0].title, 'Running Socks (3-pack)');
  assert.deepEqual(row.cheapest, { title: 'Running Socks (3-pack)', price: 449, currency: 'INR' });
});

test('find: the cheapest product ignores the budget (Footwear under 1500)', () => {
  const row = run('Footwear', 1500);
  assert.deepEqual(row.candidates, []);
  assert.deepEqual(row.out_of_stock_matches, []);
  assert.deepEqual(row.cheapest, { title: 'Everyday Sneakers', price: 1999, currency: 'INR' });
});

test('find: archived and draft products are never candidates', () => {
  const setup = "UPDATE products SET status = 'archived' WHERE title = 'Everyday Sneakers'; UPDATE products SET status = 'draft' WHERE title = 'Stride Lite Running Shoes';";
  assert.deepEqual(titles(run('Footwear', 2500, null, setup)), []);
});

test('find: a missing setting falls back to the defaults', () => {
  const row = run('Footwear', 2500, null, "UPDATE settings SET value = '{}'::jsonb WHERE key = 'recommendations';");
  assert.deepEqual(row.settings, { over_budget_percent: 10, max_over_budget_picks: 1, max_candidates: 500 });
});
