'use strict';
// Tests for code-nodes/module-3a-return-requests/01-validate-request.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-3a-return-requests/01-validate-request.js';
const good = {
  request_reference: 'test-rr-1', customer_email: 'priya.sharma@example.com', order_number: '#1001',
  sku: 'FTW-RS-005', reason: 'The sole arrived torn', requested_resolution: 'refund',
};
const run = async (body) => (await runCodeNode(FILE, { input: [{ headers: {}, body }] }))[0];

test('validate: a complete request is ok and comes out clean', async () => {
  const out = await run({ ...good, request_reference: ' test-rr-1 ', customer_email: ' Priya.Sharma@Example.com ',
    order_number: '1001', sku: ' ftw-rs-005 ', reason: '  The sole arrived torn ' });
  assert.equal(out.ok, true);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.req, { ...good, additional_info: '' });
});

test('validate: each required field missing is an error', async () => {
  const out = await run({});
  assert.equal(out.ok, false);
  assert.deepEqual(out.errors, ['request_reference is required', 'customer_email is required', 'order_number is required',
    'sku is required', 'reason is required', 'requested_resolution is required']);
});

test('validate: a bad email is an error', async () => {
  const out = await run({ ...good, customer_email: 'priya-at-example' });
  assert.deepEqual(out.errors, ['customer_email is not a valid email']);
});

test('validate: requested_resolution must be refund, exchange or store_credit', async () => {
  const out = await run({ ...good, requested_resolution: 'cash' });
  assert.deepEqual(out.errors, ['requested_resolution must be one of refund, exchange, store_credit']);
  assert.equal((await run({ ...good, requested_resolution: 'Store_Credit' })).req.requested_resolution, 'store_credit');
});

test('validate: length limits', async () => {
  assert.equal((await run({ ...good, reason: 'x'.repeat(1000) })).ok, true);
  assert.deepEqual((await run({ ...good, reason: 'x'.repeat(1001) })).errors, ['reason is too long (max 1000)']);
  assert.deepEqual((await run({ ...good, additional_info: 'x'.repeat(1001) })).errors, ['additional_info is too long (max 1000)']);
  assert.deepEqual((await run({ ...good, request_reference: 'x'.repeat(201) })).errors, ['request_reference is too long (max 200)']);
  assert.deepEqual((await run({ ...good, sku: 'X'.repeat(51) })).errors, ['sku is too long (max 50)']);
  assert.deepEqual((await run({ ...good, order_number: '#' + '1'.repeat(20) })).errors, ['order_number is too long (max 20)']);
});

test('validate: order_number must look like #1001 or #T3001', async () => {
  assert.equal((await run({ ...good, order_number: '#T3001' })).req.order_number, '#T3001');
  assert.equal((await run({ ...good, order_number: 't3001' })).req.order_number, '#T3001');
  assert.deepEqual((await run({ ...good, order_number: "#1001' OR 1=1" })).errors, ['order_number is not valid']);
  assert.deepEqual((await run({ ...good, order_number: 'ABC' })).errors, ['order_number is not valid']);
});

test('validate: additional_info is kept, trimmed', async () => {
  assert.equal((await run({ ...good, additional_info: '  photo sent  ' })).req.additional_info, 'photo sent');
});

test('validate: a missing body is treated as empty', async () => {
  const out = (await runCodeNode(FILE, { input: [{ headers: {} }] }))[0];
  assert.equal(out.ok, false);
  assert.equal(out.errors.length, 6);
});
