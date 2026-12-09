'use strict';
// Tests for code-nodes/module-5-product-recommendations/03-get-customer-context.sql (real database, as
// ecommerce_app, rolled back). Params: $1 customer_email ('' = guest).
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('../module-2/pg');

const FILE = 'code-nodes/module-5-product-recommendations/03-get-customer-context.sql';
const run = (email, setup = '') => queryFile(FILE, { params: [email], setup })[0];
const titles = (row) => row.owned.map((o) => o.title).sort();

test('context: a known customer gets owned products with product_id, title and category only', () => {
  const row = run('vikram.singh@example.com');
  assert.equal(typeof row.customer_id, 'number');
  // paid: AuraSound + Resistance Bands; pending: Adjustable Dumbbell Set (pending still counts as owned)
  assert.deepEqual(titles(row), ['Adjustable Dumbbell Set', 'AuraSound Wireless Headphones', 'Resistance Bands Set']);
  for (const o of row.owned) assert.deepEqual(Object.keys(o).sort(), ['category', 'product_id', 'title']);
  assert.deepEqual(row.owned_categories, ['Audio', 'Fitness']);
});

test('context: the email is matched case-insensitively', () => {
  assert.equal(titles(run('Vikram.Singh@Example.com')).length, 3);
});

test('context: a guest gets no customer, nothing owned, and the 4 catalogue categories', () => {
  const row = run('');
  assert.equal(row.customer_id, null);
  assert.deepEqual(row.owned, []);
  assert.deepEqual(row.owned_categories, []);
  assert.deepEqual(row.catalog_categories, ['Accessories', 'Audio', 'Fitness', 'Footwear']);
});

test('context: products only in a refunded order are not owned', () => {
  // Kavya's refunded order holds Yoga Mat + Stride Lite; her paid orders don't
  const t = titles(run('kavya.reddy@example.com'));
  assert.equal(t.includes('Stride Lite Running Shoes'), false);
  assert.equal(t.includes('Yoga Mat (6mm)'), false);
  assert.equal(t.includes('AuraSound Wireless Headphones'), true);
});

test('context: products only in a voided order are not owned', () => {
  // Arjun's voided order holds the water bottle; his paid orders don't
  assert.equal(titles(run('arjun.mehta@example.com')).includes('Insulated Water Bottle 1L'), false);
});

test('context: a partially refunded order still counts as owned', () => {
  const setup = `UPDATE orders SET payment_status = 'partially_refunded'
                 WHERE customer_id = (SELECT id FROM customers WHERE email = 'vikram.singh@example.com') AND payment_status = 'paid';`;
  assert.equal(titles(run('vikram.singh@example.com', setup)).includes('AuraSound Wireless Headphones'), true);
});

test('context: archived products are not in the catalogue categories', () => {
  const setup = "UPDATE products SET status = 'archived' WHERE category = 'Accessories';";
  assert.deepEqual(run('', setup).catalog_categories, ['Audio', 'Fitness', 'Footwear']);
});
