'use strict';
// Tests for code-nodes/module-5-product-recommendations/01-validate-request.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-5-product-recommendations/01-validate-request.js';
const good = {
  request_id: 'req-5001', session_id: 'sess-51', customer_email: 'meera.nair@example.com',
  message: 'Road running shoes under 3000',
};
// n8n's Webhook node hands the request over as { headers, params, query, body }
const run = async (body) => (await runCodeNode(FILE, { input: [{ headers: {}, body }] }))[0];

test('validate: a complete request is ok and comes out clean', async () => {
  const out = await run(good);
  assert.equal(out.ok, true);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.req, { ...good, form: { category: null, budget_max: null } });
});

test('validate: ids and message are trimmed, email lower-cased', async () => {
  const out = await run({ ...good, request_id: ' req-5001 ', customer_email: ' Meera.Nair@Example.com ', message: '  hi there  ' });
  assert.equal(out.req.request_id, 'req-5001');
  assert.equal(out.req.customer_email, 'meera.nair@example.com');
  assert.equal(out.req.message, 'hi there');
});

test('validate: missing request_id, session_id and message are errors', async () => {
  const out = await run({ customer_email: good.customer_email, message: '  ' });
  assert.equal(out.ok, false);
  assert.deepEqual(out.errors, ['request_id is required', 'session_id is required', 'message is required']);
});

test('validate: no email is a guest', async () => {
  const { customer_email, ...rest } = good;
  const out = await run(rest);
  assert.equal(out.ok, true);
  assert.equal(out.req.customer_email, '');
});

test('validate: a bad email is an error', async () => {
  const out = await run({ ...good, customer_email: 'meera.example.com' });
  assert.deepEqual(out.errors, ['customer_email is not a valid email']);
});

test('validate: 1001 characters is too long, 1000 is fine', async () => {
  assert.deepEqual((await run({ ...good, message: 'a'.repeat(1001) })).errors, ['message is too long (max 1000)']);
  assert.equal((await run({ ...good, message: 'a'.repeat(1000) })).ok, true);
});

test('validate: ids over 200 characters are errors', async () => {
  const out = await run({ ...good, request_id: 'x'.repeat(201), session_id: 'y'.repeat(201) });
  assert.deepEqual(out.errors, ['request_id is too long (max 200)', 'session_id is too long (max 200)']);
});

test('validate: budget_max "3000" becomes the number 3000', async () => {
  const out = await run({ ...good, budget_max: '3000' });
  assert.equal(out.ok, true);
  assert.equal(out.req.form.budget_max, 3000);
});

test('validate: budget_max 0, -5, "abc" and 10000001 are errors; empty means none', async () => {
  for (const bad of [0, -5, 'abc', 10000001]) {
    assert.deepEqual((await run({ ...good, budget_max: bad })).errors,
      ['budget_max must be a number between 1 and 10000000'], `budget_max ${bad}`);
  }
  assert.equal((await run({ ...good, budget_max: '' })).req.form.budget_max, null);
  assert.equal((await run({ ...good, budget_max: null })).req.form.budget_max, null);
});

test('validate: category is trimmed, empty becomes null, over 50 characters is an error', async () => {
  assert.equal((await run({ ...good, category: ' Footwear ' })).req.form.category, 'Footwear');
  assert.equal((await run({ ...good, category: '   ' })).req.form.category, null);
  assert.deepEqual((await run({ ...good, category: 'c'.repeat(51) })).errors, ['category is too long (max 50)']);
});

test('validate: a body that is not an object is just missing fields', async () => {
  const out = await run(undefined);
  assert.equal(out.ok, false);
  assert.equal(out.errors.length, 3);
});
