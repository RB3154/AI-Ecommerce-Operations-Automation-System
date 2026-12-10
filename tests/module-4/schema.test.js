'use strict';
// Tests for database/migrations/2026-12-10-module-4.sql (real database, as ecommerce_app, rolled back).
const test = require('node:test');
const assert = require('node:assert/strict');
const { runSql } = require('../module-5/sql');

// A test cart (checkout ids 33000092xx are test-only).
const cart = `INSERT INTO abandoned_carts (checkout_id, cart_value) VALUES (3300009290, 100);`;
const msg = (attempt = 1) => `INSERT INTO abandoned_cart_messages (cart_id, attempt_number)
  SELECT id, ${attempt} FROM abandoned_carts WHERE checkout_id = 3300009290;`;

test('schema: abandoned_carts.accepts_marketing exists, not null, default false', () => {
  const r = runSql(`SELECT is_nullable, column_default FROM information_schema.columns
    WHERE table_name = 'abandoned_carts' AND column_name = 'accepts_marketing'`);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ is_nullable: 'NO', column_default: 'false' }]);
});

test('schema: abandoned_cart_messages has the expected columns', () => {
  const r = runSql(`SELECT column_name FROM information_schema.columns
    WHERE table_name = 'abandoned_cart_messages' ORDER BY ordinal_position`);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows.map((x) => x.column_name),
    ['id', 'cart_id', 'attempt_number', 'status', 'writer', 'subject', 'body', 'error_message', 'created_at', 'sent_at']);
});

test('schema: a new message starts as sending', () => {
  const r = runSql('SELECT status FROM abandoned_cart_messages m JOIN abandoned_carts c ON c.id = m.cart_id WHERE c.checkout_id = 3300009290',
    { setup: cart + msg() });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ status: 'sending' }]);
});

test('schema: a second message for the same cart and attempt is refused', () => {
  const r = runSql('SELECT 1 AS x', { setup: cart + msg() + msg() });
  assert.equal(r.ok, false);
  assert.match(r.error, /duplicate key/);
});

test('schema: attempt_number 3 is refused', () => {
  const r = runSql('SELECT 1 AS x', { setup: cart + msg(3) });
  assert.equal(r.ok, false);
  assert.match(r.error, /check constraint/);
});

test('schema: ecommerce_app can insert and update a message but not delete it', () => {
  const upd = runSql(`SELECT m.status FROM abandoned_cart_messages m JOIN abandoned_carts c ON c.id = m.cart_id
    WHERE c.checkout_id = 3300009290`,
  { setup: cart + msg() + ` UPDATE abandoned_cart_messages SET status = 'sent', sent_at = now()
      WHERE cart_id = (SELECT id FROM abandoned_carts WHERE checkout_id = 3300009290);` });
  assert.equal(upd.ok, true, upd.error);
  assert.deepEqual(upd.rows, [{ status: 'sent' }]);
  const del = runSql('SELECT 1 AS x', { setup: cart + msg() + ' DELETE FROM abandoned_cart_messages;' });
  assert.equal(del.ok, false);
  assert.match(del.error, /permission denied/);
});

test('schema: abandoned_cart setting is 24 / 24 / 2 / 3 / 50', () => {
  const r = runSql("SELECT value FROM settings WHERE key = 'abandoned_cart'");
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ value: {
    first_contact_after_hours: 24, follow_up_after_hours: 24, max_attempts: 2, expire_after_days: 3, max_carts_per_run: 50,
  } }]);
});
