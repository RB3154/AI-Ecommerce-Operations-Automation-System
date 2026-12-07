'use strict';
// Tests for code-nodes/module-2a-build-knowledge-base/01-get-knowledge-sources.sql (runs against the real
// database as ecommerce_app, rolled back). Needs the Docker stack running.
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('./pg');

const FILE = 'code-nodes/module-2a-build-knowledge-base/01-get-knowledge-sources.sql';
const SETUP = `
INSERT INTO knowledge_documents (slug, category, title, content) VALUES ('zz-test-doc', 'test', 'Test Doc', E'## A\\nText.');
INSERT INTO products (shopify_product_id, shopify_variant_id, shopify_inventory_item_id, sku, title, description, category,
                      price, inventory_quantity, low_stock_threshold, status, product_data, is_simulated)
VALUES (8999999901, 4499999901, 4599999901, 'ZZ-TEST-1', 'Archived Test Product', 'Old.', 'Test', 100, 1, 1, 'archived',
        '{"specs": {"a": 1}, "tags": ["x"]}', true);`;

const rows = queryFile(FILE, { setup: SETUP }).map((r) => r.source);
const policies = rows.filter((s) => s.kind === 'policy');
const products = rows.filter((s) => s.kind === 'product');

test('sources: one row per knowledge document, including a new one', () => {
  assert.equal(policies.length, 8);   // 7 seeded + the test doc
  assert.ok(policies.some((s) => s.slug === 'zz-test-doc'));
  assert.ok(policies.every((s) => s.title && s.content && s.category));
});

test('sources: one row per ACTIVE product, archived ones left out', () => {
  assert.equal(products.length, 15);
  assert.ok(!products.some((s) => s.title === 'Archived Test Product'));
});

test('sources: product rows carry specs and tags but never price or stock', () => {
  for (const s of products) {
    assert.equal(typeof s.specs, 'object');
    assert.ok(Array.isArray(s.tags));
    for (const k of ['price', 'inventory_quantity', 'low_stock_threshold']) assert.ok(!(k in s), `${s.title} has ${k}`);
  }
});
