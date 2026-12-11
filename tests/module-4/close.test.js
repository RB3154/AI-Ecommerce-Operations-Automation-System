'use strict';
// Tests for code-nodes/module-4b-recovery-check/01-close-finished-carts.sql (real database, ecommerce_app, rolled back).
// The seeded carts are in the database too, so every check looks only at the test carts (33000092xx).
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop: queryFile } = require('../module-3/pg-top');
const { testCartSetup, testOrderSetup } = require('./fixtures');

const FILE = 'code-nodes/module-4b-recovery-check/01-close-finished-carts.sql';
const cart = (id) => `SELECT c.recovery_status, c.next_follow_up_at IS NULL AS no_next, o.order_number AS recovered_order,
  c.checkout_data->>'recovery_note' AS note
  FROM abandoned_carts c LEFT JOIN orders o ON o.id = c.recovered_order_id WHERE c.checkout_id = ${id}`;
const close = (setup, id) => queryFile(FILE, { setup, after: cart(id) });

test('close: an order with the cart\'s checkout_id is recovered', () => {
  const { after } = close(testCartSetup({ checkoutId: 3300009201 })
    + testOrderSetup({ number: '#T4201', email: 'arjun.mehta@example.com', checkoutId: 3300009201 }), 3300009201);
  assert.deepEqual(after[0], { recovery_status: 'recovered', no_next: true, recovered_order: '#T4201', note: null });
});

test('close: later order by the same customer is recovered with recovered_order_id', () => {
  const { after } = close(testCartSetup({ checkoutId: 3300009201, hoursAgo: 26 }) + testOrderSetup({ number: '#T4201', hoursAgo: 2 }), 3300009201);
  assert.equal(after[0].recovery_status, 'recovered');
  assert.equal(after[0].recovered_order, '#T4201');
});

test('close: guest cart and a later guest order with that email is recovered', () => {
  const setup = testCartSetup({ checkoutId: 3300009201, email: 'guest.shopper@example.org', guest: true })
    + testOrderSetup({ number: '#T4201', email: 'Guest.Shopper@example.org', guest: true });
  assert.equal(close(setup, 3300009201).after[0].recovery_status, 'recovered');
});

test('close: an order created BEFORE the cart does not count', () => {
  const setup = testCartSetup({ checkoutId: 3300009201, hoursAgo: 25 }) + testOrderSetup({ number: '#T4201', hoursAgo: 30 });
  assert.equal(close(setup, 3300009201).after[0].recovery_status, 'pending');
});

test('close: a voided order does not count', () => {
  const setup = testCartSetup({ checkoutId: 3300009201 }) + testOrderSetup({ number: '#T4201', payment: 'voided' });
  assert.equal(close(setup, 3300009201).after[0].recovery_status, 'pending');
});

test('close: a 4-day-old cart is exhausted; a 2-day-old cart is unchanged', () => {
  const old = close(testCartSetup({ checkoutId: 3300009201, hoursAgo: 96 }), 3300009201).after[0];
  assert.deepEqual(old, { recovery_status: 'exhausted', no_next: true, recovered_order: null, note: null });
  assert.equal(close(testCartSetup({ checkoutId: 3300009201, hoursAgo: 48, status: 'contacted', attempts: 1 }), 3300009201).after[0].recovery_status, 'contacted');
});

test('close: no consent is cancelled no_marketing_consent; no email is cancelled no_email', () => {
  const a = close(testCartSetup({ checkoutId: 3300009201, consent: false }), 3300009201).after[0];
  assert.deepEqual(a, { recovery_status: 'cancelled', no_next: true, recovered_order: null, note: 'no_marketing_consent' });
  const b = close(testCartSetup({ checkoutId: 3300009201, email: null, guest: true }), 3300009201).after[0];
  assert.equal(b.recovery_status, 'cancelled');
  assert.equal(b.note, 'no_email');
});

test('close: recovered wins over exhausted and cancelled', () => {
  const setup = testCartSetup({ checkoutId: 3300009201, hoursAgo: 100, consent: false }) + testOrderSetup({ number: '#T4201', hoursAgo: 50 });
  assert.equal(close(setup, 3300009201).after[0].recovery_status, 'recovered');
});

test('close: recovered / exhausted / cancelled / failed carts are never touched', () => {
  for (const status of ['recovered', 'exhausted', 'cancelled', 'failed']) {
    const setup = testCartSetup({ checkoutId: 3300009201, hoursAgo: 200, status, consent: false }) + testOrderSetup({ number: '#T4201', hoursAgo: 2 });
    const r = close(setup, 3300009201).after[0];
    assert.equal(r.recovery_status, status);
    assert.equal(r.recovered_order, null, status);
  }
});

test('close: returns the four counts', () => {
  const setup = testCartSetup({ checkoutId: 3300009201 }) + testOrderSetup({ number: '#T4201' })
    + testCartSetup({ checkoutId: 3300009202, email: 'rohan.gupta@example.com', hoursAgo: 96 })
    + testCartSetup({ checkoutId: 3300009203, email: 'kavya.reddy@example.com', consent: false })
    + testCartSetup({ checkoutId: 3300009204, email: null, guest: true });
  const rows = queryFile(FILE, { setup: 'UPDATE abandoned_carts SET recovery_status = \'exhausted\' WHERE checkout_id NOT BETWEEN 3300009200 AND 3300009299;\n' + setup });
  assert.deepEqual(rows[0], { recovered: 1, exhausted: 1, cancelled_no_consent: 1, cancelled_no_email: 1 });
});
