'use strict';
// Phase 6: helpers shared by the journey script and the AI question set.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { shopifySignature } = require('./http');
const { notPublishedError } = require('./http');
const { maskEmail } = require('./mask');
const { mailpitQuery } = require('./mailpit');

test('shopifySignature: base64 HMAC-SHA256 of the exact raw body', () => {
  assert.equal(shopifySignature('{"a":1}', 'k'), crypto.createHmac('sha256', 'k').update('{"a":1}').digest('base64'));
  assert.notEqual(shopifySignature('{"a": 1}', 'k'), shopifySignature('{"a":1}', 'k'));
});

test('maskEmail: keeps the first letter and the domain', () => {
  assert.equal(maskEmail('mail to priya.k@example.com failed'), 'mail to p***@example.com failed');
});

test('notPublishedError: a 404 from a webhook says which workflow path is not published', () => {
  const e = notPublishedError(404, '/webhook/support/message');
  assert.ok(e instanceof Error);
  assert.equal(e.message, 'Not published: /webhook/support/message');
  assert.equal(notPublishedError(200, '/webhook/support/message'), null);
});

test('mailpitQuery: searches by the exact recipient address', () => {
  assert.equal(mailpitQuery('journey-abc@example.com'), 'to:journey-abc@example.com');
});

test('localBase (L-1): only localhost / 127.0.0.1 targets are allowed, since requests carry signed secrets', () => {
  const { localBase } = require('./local');
  assert.equal(localBase('http://localhost:5679'), 'http://localhost:5679');
  assert.equal(localBase('http://127.0.0.1:8025/'), 'http://127.0.0.1:8025');
  for (const bad of ['http://evil.example.com', 'https://localhost.evil.com', 'http://10.0.0.5:5679', 'not a url'])
    assert.throws(() => localBase(bad), /only localhost/);
});

// Shopify live demo: while APP_MODE=live, mock senders must not send (fake data would be saved as real).
test('assertMockMode: refuses when APP_MODE is live, allows mock or unset', () => {
  const { assertMockMode } = require('./env');
  const saved = process.env.APP_MODE;
  delete process.env.APP_MODE;
  try {
    assert.throws(() => assertMockMode({ APP_MODE: 'live' }), /APP_MODE is live: mock senders are off/);
    assert.doesNotThrow(() => assertMockMode({ APP_MODE: 'mock' }));
    assert.doesNotThrow(() => assertMockMode({}));
    process.env.APP_MODE = 'live';
    assert.throws(() => assertMockMode({ APP_MODE: 'mock' }), /APP_MODE is live/);
  } finally {
    if (saved === undefined) delete process.env.APP_MODE; else process.env.APP_MODE = saved;
  }
});

test('postShopify: refuses before sending when APP_MODE is live', async () => {
  const { postShopify } = require('./http');
  const saved = process.env.APP_MODE;
  process.env.APP_MODE = 'live';
  try {
    await assert.rejects(postShopify('/webhook/shopify/orders-create', {}, { topic: 'orders/create', webhookId: 'x', secret: 'k' }),
      /APP_MODE is live/);
  } finally {
    if (saved === undefined) delete process.env.APP_MODE; else process.env.APP_MODE = saved;
  }
});
