'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/01-validate-message.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-2b-ai-customer-support/01-validate-message.js';
const good = {
  message_id: 'msg-2001', session_id: 'sess-01', customer_email: 'kavya.reddy@example.com',
  message: 'Where is my order #1005?', channel: 'webhook',
};
// n8n's Webhook node hands the request over as { headers, params, query, body }
const run = async (body) => (await runCodeNode(FILE, { input: [{ headers: {}, body }] }))[0];

test('validate: a complete message is ok and comes out clean', async () => {
  const out = await run(good);
  assert.equal(out.ok, true);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.msg, { ...good });
});

test('validate: missing message_id is an error', async () => {
  const { message_id, ...rest } = good;
  const out = await run(rest);
  assert.equal(out.ok, false);
  assert.deepEqual(out.errors, ['message_id is required']);
});

test('validate: missing session_id is an error', async () => {
  const out = await run({ ...good, session_id: '  ' });
  assert.deepEqual(out.errors, ['session_id is required']);
});

test('validate: a bad email is an error', async () => {
  const out = await run({ ...good, customer_email: 'kavya.example.com' });
  assert.equal(out.ok, false);
  assert.deepEqual(out.errors, ['customer_email is not a valid email']);
});

test('validate: a message that is empty after trimming is an error', async () => {
  const out = await run({ ...good, message: '   \n ' });
  assert.deepEqual(out.errors, ['message is required']);
});

test('validate: 1001 characters is too long, 1000 is fine', async () => {
  assert.deepEqual((await run({ ...good, message: 'a'.repeat(1001) })).errors, ['message is too long (max 1000)']);
  assert.equal((await run({ ...good, message: 'a'.repeat(1000) })).ok, true);
});

test('validate: email is trimmed and lowercased, message trimmed, channel fixed to webhook', async () => {
  const out = await run({ ...good, customer_email: ' Kavya.Reddy@Example.com ', message: '  Hi there  ', channel: 'anything' });
  assert.equal(out.ok, true);
  assert.equal(out.msg.customer_email, 'kavya.reddy@example.com');
  assert.equal(out.msg.message, 'Hi there');
  assert.equal(out.msg.channel, 'webhook');
});

test('validate: overlong ids are rejected (they go into a database column and a Slack message)', async () => {
  const out = await run({ ...good, message_id: 'x'.repeat(201) });
  assert.deepEqual(out.errors, ['message_id is too long (max 200)']);
});

test('validate: no body at all lists every missing field', async () => {
  const out = (await runCodeNode(FILE, { input: [{ headers: {} }] }))[0];
  assert.equal(out.ok, false);
  assert.deepEqual(out.errors, ['message_id is required', 'session_id is required',
    'customer_email is not a valid email', 'message is required']);
});
