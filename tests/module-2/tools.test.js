'use strict';
// Tests for the AI agent's two Postgres tools (real database, as ecommerce_app, rolled back):
//   07-tool-order-status.sql          params: order number (from the AI), customer email (from the WORKFLOW)
//   08-tool-product-availability.sql  params: product name (from the AI)
// Each returns ONE row with one column "result" (JSON), so the agent always gets an answer, even "not found".
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFile } = require('./pg');

const ORDER = 'code-nodes/module-2b-ai-customer-support/07-tool-order-status.sql';
const PRODUCT = 'code-nodes/module-2b-ai-customer-support/08-tool-product-availability.sql';

const SETUP = `
INSERT INTO customers (name, email, is_simulated) VALUES
  ('Test Customer A', 'test-a-2020@example.com', true), ('Test Customer B', 'test-b-2020@example.com', true);
INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, currency, payment_status,
                    fulfillment_status, order_data, is_simulated, created_at)
VALUES (9900000001, '#9001', (SELECT id FROM customers WHERE email = 'test-a-2020@example.com'), 2948.00, 'INR', 'paid',
        'unfulfilled', '{"line_items": [{"title": "Stride Lite Running Shoes", "quantity": 1}, {"title": "Running Socks", "quantity": 2}]}',
        true, '2020-03-05 10:00:00+05:30');`;
const order = (num, email) => queryFile(ORDER, { params: [num, email], setup: SETUP })[0].result;

test('order tool: the customer\'s own order is found with its status, total, date and items', () => {
  const r = order('9001', 'test-a-2020@example.com');
  assert.equal(r.found, true);
  assert.equal(r.order_number, '#9001');
  assert.equal(r.payment_status, 'paid');
  assert.equal(r.fulfillment_status, 'unfulfilled');
  assert.equal(r.total, '2948.00');
  assert.equal(r.currency, 'INR');
  assert.equal(r.placed_on, '5 March 2020');
  assert.equal(r.order_date, undefined); // renamed: the AI read "order_date" as a ship date
  assert.deepEqual(r.items, ['Stride Lite Running Shoes (x1)', 'Running Socks (x2)']);
  assert.equal(r.simulated, true);
});

test('order tool: ANOTHER customer\'s email never gets the order (found: false, nothing about it)', () => {
  const r = order('9001', 'test-b-2020@example.com');
  assert.deepEqual(r, { found: false, reason: 'No order with this number for this customer' });
});

test('order tool: "#9001", " 9001 " and the email in capitals all work for the owner', () => {
  assert.equal(order('#9001', 'TEST-A-2020@example.com').found, true);
  assert.equal(order(' 9001 ', 'test-a-2020@example.com').found, true);
});

test('order tool: an unknown number or an empty one → found: false', () => {
  assert.equal(order('987654', 'test-a-2020@example.com').found, false);
  assert.equal(order('', 'test-a-2020@example.com').found, false);
});

test('order tool: SQL-looking input is just a string that matches nothing', () => {
  assert.equal(order("9001' OR '1'='1", 'test-b-2020@example.com').found, false);
});

const STOCK = `
UPDATE products SET inventory_quantity = 0 WHERE title = 'Portable Bluetooth Speaker';
UPDATE products SET inventory_quantity = 5, low_stock_threshold = 10 WHERE title = 'AuraSound Wireless Headphones';
UPDATE products SET inventory_quantity = 18, low_stock_threshold = NULL WHERE title = 'Studio Monitor Headphones';`;
const product = (name) => queryFile(PRODUCT, { params: [name], setup: STOCK })[0].result;

test('product tool: "bluetooth speaker" → the speaker, out of stock, with its price', () => {
  const r = product('bluetooth speaker');
  assert.equal(r.found, true);
  assert.equal(r.products.length, 1);
  assert.deepEqual(r.products[0], { title: 'Portable Bluetooth Speaker', price: '1799.00', currency: 'INR',
    stock_status: 'out_of_stock' });
});

test('product tool: "AuraSound headphones" (plural, not the exact title) → AuraSound, low stock', () => {
  const r = product('AuraSound headphones');
  assert.deepEqual(r.products.map((p) => [p.title, p.stock_status]), [['AuraSound Wireless Headphones', 'low_stock']]);
});

test('product tool: "headphone" → both headphones (at most 3), each with its own status', () => {
  const r = product('headphone');
  assert.deepEqual(r.products.map((p) => [p.title, p.stock_status]),
    [['AuraSound Wireless Headphones', 'low_stock'], ['Studio Monitor Headphones', 'in_stock']]);
});

test('product tool: never returns the exact stock count', () => {
  const r = product('headphone');
  for (const p of r.products) assert.ok(!('inventory_quantity' in p) && !('quantity' in p));
});

test('product tool: no match, or only tiny words → found: false', () => {
  assert.deepEqual(product('flying carpet'), { found: false, reason: 'No product matches this name' });
  assert.equal(product('a').found, false);
  assert.equal(product('%').found, false);
});
