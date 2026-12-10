'use strict';
// Tests for code-nodes/module-4a-cart-received/02-save-cart.sql (real database, as ecommerce_app, rolled back).
// Params: $1 checkout_id, $2 email ('' = none), $3 first_name ('' = none), $4 accepts_marketing, $5 recovery_url ('' = none),
//         $6 currency, $7 line_items (JSON text), $8 cart_value, $9 abandoned_at (ISO), $10 is_simulated
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop: queryFile } = require('../module-3/pg-top');
const { LINES, testCartSetup } = require('./fixtures');

const FILE = 'code-nodes/module-4a-cart-received/02-save-cart.sql';
const AT = '2026-12-09T05:00:00.000Z';
const params = ({ id = '3300009260', email = 'neha.kapoor@example.com', consent = 'true' } = {}) =>
  [id, email, 'Neha', consent, 'https://mock-store.local/checkouts/recover/t', 'INR', JSON.stringify([LINES.watch]), '7499', AT, 'true'];
const cartRow = (id) => `SELECT c.recovery_status, c.recovery_attempts, c.customer_id IS NOT NULL AS has_customer,
  c.cart_value::float AS cart_value, c.accepts_marketing, c.is_simulated, c.checkout_data->>'email' AS email,
  c.checkout_data->>'first_name' AS first_name,
  to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS created,
  to_char(c.next_follow_up_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS next_due,
  jsonb_array_length(c.cart_items) AS lines
  FROM abandoned_carts c WHERE c.checkout_id = ${id}`;

test('save-cart: new cart for a known email is new, customer found, pending, next due = abandoned_at + 24 h', () => {
  const { rows, after } = queryFile(FILE, { params: params(), after: cartRow(3300009260) });
  assert.equal(rows[0].save_result, 'new');
  assert.equal(rows[0].customer_found, true);
  assert.equal(typeof rows[0].cart_row_id, 'number');
  assert.deepEqual(after[0], { recovery_status: 'pending', recovery_attempts: 0, has_customer: true, cart_value: 7499,
    accepts_marketing: true, is_simulated: true, email: 'neha.kapoor@example.com', first_name: 'Neha',
    created: '2026-12-09T05:00', next_due: '2026-12-10T05:00', lines: 1 });
});

test('save-cart: a guest email is new with no customer, email kept in checkout_data', () => {
  const { rows, after } = queryFile(FILE, { params: params({ email: 'guest.shopper@example.org' }), after: cartRow(3300009260) });
  assert.equal(rows[0].save_result, 'new');
  assert.equal(rows[0].customer_found, false);
  assert.equal(after[0].has_customer, false);
  assert.equal(after[0].email, 'guest.shopper@example.org');
});

test('save-cart: no email is still saved', () => {
  const { rows, after } = queryFile(FILE, { params: params({ email: '' }), after: cartRow(3300009260) });
  assert.equal(rows[0].save_result, 'new');
  assert.equal(after[0].email, null);
});

test('save-cart: same checkout_id again is duplicate and changes nothing', () => {
  const { rows, after } = queryFile(FILE, { params: params({ id: '3300009201', consent: 'false' }),
    setup: testCartSetup({ checkoutId: 3300009201, status: 'contacted', attempts: 1 }), after: cartRow(3300009201) });
  assert.deepEqual(rows[0], { cart_row_id: null, save_result: 'duplicate', customer_found: true });
  assert.equal(after[0].recovery_status, 'contacted');
  assert.equal(after[0].recovery_attempts, 1);
  assert.equal(after[0].accepts_marketing, true);
});

test('save-cart: accepts_marketing false is stored', () => {
  const { after } = queryFile(FILE, { params: params({ consent: 'false' }), after: cartRow(3300009260) });
  assert.equal(after[0].accepts_marketing, false);
});
