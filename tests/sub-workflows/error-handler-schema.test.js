'use strict';
// Tests for database/migrations/2026-12-10-phase-5-error-handler.sql (real database, read-only).
const test = require('node:test');
const assert = require('node:assert/strict');
const { runSql } = require('../module-5/sql');

test('schema: processed_events.execution_reference is a nullable text column', () => {
  const r = runSql(`SELECT data_type, is_nullable FROM information_schema.columns
    WHERE table_name = 'processed_events' AND column_name = 'execution_reference'`);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.rows, [{ data_type: 'text', is_nullable: 'YES' }]);
});

test('schema: partial index on execution_reference for processing rows', () => {
  const r = runSql(`SELECT indexdef FROM pg_indexes
    WHERE tablename = 'processed_events' AND indexname = 'processed_events_processing_exec_idx'`);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.rows.length, 1);
  assert.match(r.rows[0].indexdef, /\(execution_reference\) WHERE \(status = 'processing'::text\)/);
});
