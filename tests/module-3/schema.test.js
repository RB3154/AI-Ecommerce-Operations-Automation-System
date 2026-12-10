'use strict';
// Tests for database/migrations/2026-12-10-module-3.sql (real database, as ecommerce_app, rolled back).
const test = require('node:test');
const assert = require('node:assert/strict');
const { runSql } = require('../module-5/sql');

// A return request for Priya's seeded order #1001 (no seeded request uses that line).
const request = `INSERT INTO return_requests (request_reference, order_id, customer_id, product_id, return_reason, requested_resolution)
  SELECT 'test-rr-schema', o.id, o.customer_id, p.id, 'arrived torn', 'refund'
  FROM orders o, products p WHERE o.order_number = '#1001' AND p.sku = 'FTW-RS-005';`;
const HASH = 'a'.repeat(64);
const link = (hash = HASH) => `INSERT INTO refund_decision_links (return_request_id, token_hash, expires_at)
  SELECT id, '${hash}', now() + interval '7 days' FROM return_requests WHERE request_reference = 'test-rr-schema';`;

test('schema: refund_decision_links exists with the expected columns', () => {
  const r = runSql(`SELECT column_name FROM information_schema.columns
    WHERE table_name = 'refund_decision_links' ORDER BY ordinal_position`);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows.map((x) => x.column_name),
    ['id', 'return_request_id', 'token_hash', 'expires_at', 'used_at', 'created_at']);
});

test('schema: a token_hash that is not 64 hex chars is refused', () => {
  const r = runSql('SELECT 1 AS x', { setup: request + link('not-a-hash') });
  assert.equal(r.ok, false);
  assert.match(r.error, /check constraint/);
});

test('schema: a second link for the same request is refused', () => {
  const r = runSql('SELECT 1 AS x', { setup: request + link() + link('b'.repeat(64)) });
  assert.equal(r.ok, false);
  assert.match(r.error, /duplicate key/);
});

test('schema: ecommerce_app can insert and update a link but not delete it', () => {
  const upd = runSql(`SELECT (used_at IS NOT NULL) AS used FROM refund_decision_links WHERE token_hash = '${HASH}'`,
    { setup: request + link() + ` UPDATE refund_decision_links SET used_at = now() WHERE token_hash = '${HASH}';` });
  assert.equal(upd.ok, true, upd.error);
  assert.deepEqual(upd.rows, [{ used: true }]);
  const del = runSql('SELECT 1 AS x', { setup: request + link() + ` DELETE FROM refund_decision_links WHERE token_hash = '${HASH}';` });
  assert.equal(del.ok, false);
  assert.match(del.error, /permission denied/);
});

test('schema: returns setting has link_expiry_days 7 and decision_base_url', () => {
  const r = runSql("SELECT value FROM settings WHERE key = 'returns'");
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ value: { link_expiry_days: 7, decision_base_url: 'http://localhost:5679' } }]);
});

test('schema: ecommerce_app can update orders.payment_status and return_requests', () => {
  const r = runSql(`SELECT o.payment_status, rr.refund_status FROM orders o JOIN return_requests rr ON rr.order_id = o.id
    WHERE rr.request_reference = 'test-rr-schema'`, {
    setup: request + ` UPDATE orders SET payment_status = 'refunded' WHERE order_number = '#1001';
      UPDATE return_requests SET refund_status = 'simulated' WHERE request_reference = 'test-rr-schema';`,
  });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ payment_status: 'refunded', refund_status: 'simulated' }]);
});
