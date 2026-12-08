'use strict';
// Tests for code-nodes/module-2a-build-knowledge-base/endings/*.js (replaces logs-2a.test.js). A manual run: no
// reply fields, no delivery to mark; each ending outputs `outcome` for SUB · Finish run, which sets execution_status.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-2a-build-knowledge-base/endings/';
const chunks = [
  { source_type: 'policy', chunk_id: 'policy:returns:1' },
  { source_type: 'policy', chunk_id: 'policy:returns:2' },
  { source_type: 'product', chunk_id: 'product:1' },
];

test('rebuilt: success with chunk counts taken from "Build chunks" (code, not the AI)', async () => {
  // "Build chunks" ran once and returned 3 items; the harness stub exposes them through $('Build chunks').all()
  const [row] = await runCodeNode(DIR + 'rebuilt.js', {
    input: [{}], executionId: '900',
    nodes: { 'Build chunks': { all: chunks } },
  });
  assert.equal(row.workflow_name, 'knowledge-base');
  assert.equal(row.event_type, 'manual/rebuild');
  assert.equal(row.outcome, 'success');
  assert.equal('execution_status' in row, false);
  assert.equal(row.execution_reference, '900');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { collection: 'support_kb', chunks: 3, policy_chunks: 2, product_chunks: 1,
    embedding_model: 'bge-m3' });
  assert.equal(row.event_row_id, null);
});

test('failure: error (Slack alert, then log), says which step failed, says which step failed', async () => {
  const [row] = await runCodeNode(DIR + 'failure.js', {
    input: [{ message: 'connect ECONNREFUSED ollama:11434' }],
    // "Clear old vectors" ran too, so the failure came after the clear (insert/count)
    nodes: { 'Build chunks': { all: chunks }, 'Clear old vectors': { json: { result: true } } },
  });
  assert.equal(row.outcome, 'error');
  assert.equal('execution_status' in row, false);
  assert.equal(row.error_message, 'Knowledge base rebuild failed while embedding/storing: connect ECONNREFUSED ollama:11434');
  assert.equal(row.details.collection, 'support_kb');
});

test('failure: before chunks exist the database step is named', async () => {
  const [row] = await runCodeNode(DIR + 'failure.js', { input: [{ message: 'relation "knowledge_documents" does not exist' }] });
  assert.equal(row.error_message, 'Knowledge base rebuild failed while reading sources: relation "knowledge_documents" does not exist');
});

// ── Fix 2026-12-07 (editor test T5): Ollama down gave a false "success" ─────────────────────────────
// Guard 1 "Check Ollama ready" runs before "Clear old vectors"; guard 2 "Count stored points" + "All chunks stored?"
// runs after the insert. Both send failures here.
const cleared = { 'Build chunks': { all: chunks }, 'Clear old vectors': { json: { result: true } } };

test('failure: n8n error shape {error: "msg"} keeps the real reason (was "unknown error")', async () => {
  const [row] = await runCodeNode(DIR + 'failure.js', {
    input: [{ error: 'getaddrinfo ENOTFOUND ollama' }], nodes: cleared });
  assert.equal(row.error_message, 'Knowledge base rebuild failed while embedding/storing: getaddrinfo ENOTFOUND ollama');
});

test('failure: n8n error shape {error: {message, description}} keeps both', async () => {
  const [row] = await runCodeNode(DIR + 'failure.js', {
    input: [{ error: { message: 'The service refused the connection', description: 'connect ECONNREFUSED' } }],
    nodes: cleared });
  assert.equal(row.error_message,
    'Knowledge base rebuild failed while embedding/storing: The service refused the connection: connect ECONNREFUSED');
});

test('failure: Ollama check failed before the clear, so the log says nothing was deleted', async () => {
  // "Build chunks" ran, "Clear old vectors" did not (it is not in nodes, so $() throws like n8n does)
  const [row] = await runCodeNode(DIR + 'failure.js', {
    input: [{ error: 'getaddrinfo ENOTFOUND ollama' }], nodes: { 'Build chunks': { all: chunks } } });
  assert.equal(row.error_message,
    'Knowledge base rebuild failed while checking Ollama (nothing deleted): getaddrinfo ENOTFOUND ollama');
  assert.equal(row.details.chunks_prepared, 3);
});

test('failure: Qdrant holds fewer points than chunks prepared → failed, with both numbers', async () => {
  // input is the reply of "Count stored points" sent down the false branch of "All chunks stored?"
  const [row] = await runCodeNode(DIR + 'failure.js', {
    input: [{ result: { count: 0 }, status: 'ok', time: 0.001 }], nodes: cleared });
  assert.equal(row.outcome, 'error');
  assert.equal('execution_status' in row, false);
  assert.equal(row.error_message,
    'Knowledge base rebuild failed while verifying storage: Qdrant holds 0 points, expected 3');
  assert.deepEqual(row.details, { collection: 'support_kb', chunks_prepared: 3, points_stored: 0, embedding_model: 'bge-m3' });
});
