'use strict';
// Tests for database/migrations/2026-12-09-module-5.sql (real database, as ecommerce_app, rolled back).
const test = require('node:test');
const assert = require('node:assert/strict');
const { runSql } = require('./sql');

const insert = (status) => `INSERT INTO recommendation_requests (external_request_id, session_id, customer_message${status ? ', status' : ''})
  VALUES ('test-req-schema', 'test-sess-schema', 'running shoes'${status ? `, '${status}'` : ''});`;

test('schema: recommendation_requests exists, status defaults to received', () => {
  const r = runSql("SELECT status FROM recommendation_requests WHERE external_request_id = 'test-req-schema'", { setup: insert() });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ status: 'received' }]);
});

test('schema: an unknown status is refused by the check constraint', () => {
  const r = runSql('SELECT 1 AS x', { setup: insert('bogus') });
  assert.equal(r.ok, false);
  assert.match(r.error, /check constraint/);
});

test('schema: app role can insert and update but not delete', () => {
  const upd = runSql("SELECT status FROM recommendation_requests WHERE external_request_id = 'test-req-schema'",
    { setup: insert() + " UPDATE recommendation_requests SET status = 'answered' WHERE external_request_id = 'test-req-schema';" });
  assert.equal(upd.ok, true, upd.error);
  assert.deepEqual(upd.rows, [{ status: 'answered' }]);
  const del = runSql('SELECT 1 AS x', { setup: insert() + " DELETE FROM recommendation_requests WHERE external_request_id = 'test-req-schema';" });
  assert.equal(del.ok, false);
  assert.match(del.error, /permission denied/);
});

test('schema: external_request_id is unique', () => {
  const r = runSql('SELECT 1 AS x', { setup: insert() + insert() });
  assert.equal(r.ok, false);
  assert.match(r.error, /duplicate key/);
});

test('schema: recommendations setting has the three values', () => {
  const r = runSql("SELECT value FROM settings WHERE key = 'recommendations'");
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ value: { over_budget_percent: 10, max_over_budget_picks: 1, max_candidates: 500 } }]);
});
