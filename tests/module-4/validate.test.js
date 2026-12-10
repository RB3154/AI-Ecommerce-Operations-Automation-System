'use strict';
// Tests for code-nodes/module-4a-cart-received/01-validate-checkout.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-4a-cart-received/01-validate-checkout.js';
const SAMPLE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'sample-payloads', 'shopify-checkouts-create.json'), 'utf8'));
const NOW = new Date('2026-12-10T06:00:00Z');
const guard = (body) => ({ verdict: 'process', reason: null, webhook_id: 'wh-4a-1', topic: 'checkouts/create',
  shop_domain: 'demo.myshopify.com', event_row_id: 5, body });
const run = async (body, env = { APP_MODE: 'mock' }) => (await runCodeNode(FILE, { input: [guard(body)], env, now: NOW }))[0];
const sample = (over = {}) => ({ ...structuredClone(SAMPLE), ...over });

test('validate: the sample payload is ok, cart_value 7499, email lower-cased, accepts_marketing true', async () => {
  const out = await run(sample({ email: ' Neha.Kapoor@Example.com ' }));
  assert.equal(out.ok, true, out.errors.join('; '));
  assert.deepEqual(out.errors, []);
  assert.equal(out.completed, false);
  assert.equal(out.guard.event_row_id, 5);
  assert.deepEqual(out.checkout, {
    checkout_id: '3300000004', email: 'neha.kapoor@example.com', first_name: 'Neha', accepts_marketing: true,
    recovery_url: 'https://mock-store.local/checkouts/recover/mock-checkout-token-0004', currency: 'INR',
    abandoned_at: '2026-11-29T03:35:00.000Z',
    line_items: [{ product_id: '8000000012', variant_id: '4400000012', sku: 'FIT-SW-012', title: 'Fitness Smartwatch', quantity: 1, price: 7499 }],
    cart_value: 7499, is_simulated: true,
  });
});

test('validate: cart_value = sum of qty x price rounded to paise', async () => {
  const out = await run(sample({ line_items: [
    { product_id: 1, title: 'Socks', quantity: 2, price: '449.50' },
    { product_id: 2, title: 'Laces', quantity: 1, price: '0.335' },
  ] }));
  assert.equal(out.ok, true, out.errors.join('; '));
  assert.equal(out.checkout.cart_value, 899.34);
});

test('validate: missing id or no line items are errors', async () => {
  const a = await run(sample({ id: undefined }));
  assert.equal(a.ok, false);
  assert.ok(a.errors.some((e) => /id/.test(e)));
  const b = await run(sample({ line_items: [] }));
  assert.equal(b.ok, false);
  assert.ok(b.errors.some((e) => /line item/.test(e)));
});

test('validate: quantity 0, 1001, 1.5 or a negative price are errors', async () => {
  for (const li of [{ quantity: 0, price: '1' }, { quantity: 1001, price: '1' }, { quantity: 1.5, price: '1' }, { quantity: 1, price: '-5' }]) {
    const out = await run(sample({ line_items: [{ product_id: 1, title: 'X', ...li }] }));
    assert.equal(out.ok, false, JSON.stringify(li));
  }
});

test('validate: buyer_accepts_marketing "true" (string) or missing is false', async () => {
  assert.equal((await run(sample({ buyer_accepts_marketing: 'true' }))).checkout.accepts_marketing, false);
  const noFlag = sample(); delete noFlag.buyer_accepts_marketing;
  assert.equal((await run(noFlag)).checkout.accepts_marketing, false);
});

test('validate: a bad email becomes null and the checkout is still ok', async () => {
  const out = await run(sample({ email: 'not-an-email' }));
  assert.equal(out.ok, true);
  assert.equal(out.checkout.email, null);
});

test('validate: completed_at set means completed true', async () => {
  const out = await run(sample({ completed_at: '2026-11-29T10:00:00+05:30' }));
  assert.equal(out.completed, true);
});

test('validate: a javascript: recovery URL becomes null', async () => {
  const out = await run(sample({ abandoned_checkout_url: 'javascript:alert(1)' }));
  assert.equal(out.checkout.recovery_url, null);
});

test('validate: abandoned_at prefers updated_at; a date far in the future becomes now', async () => {
  const noUpd = sample(); delete noUpd.updated_at;
  assert.equal((await run(noUpd)).checkout.abandoned_at, '2026-11-29T03:30:00.000Z');
  const future = await run(sample({ updated_at: '2027-01-01T00:00:00Z' }));
  assert.equal(future.checkout.abandoned_at, NOW.toISOString());
});

test('validate: long title is cut, live mode is not simulated', async () => {
  const out = await run(sample({ line_items: [{ product_id: 1, title: 'T'.repeat(250), quantity: 1, price: '10' }] }), { APP_MODE: 'live' });
  assert.equal(out.checkout.line_items[0].title.length, 200);
  assert.equal(out.checkout.is_simulated, false);
});

test('validate: presentment_currency is preferred over the deprecated currency field', async () => {
  assert.equal((await run(sample({ presentment_currency: 'USD', currency: 'INR' }))).checkout.currency, 'USD');
  assert.equal((await run(sample({ currency: 'INR' }))).checkout.currency, 'INR');
  assert.equal((await run(sample({ currency: { currency: 'USD' } }))).checkout.currency, 'INR');
});

// Security fix M1 (docs/security/2026-12-10-module-4-differential-review.md): the first name is typed by the shopper and is
// printed in the email ("Hi <name>"), so only something that looks like a name is kept; anything else becomes null ("Hi there").
test('validate (M1): a first name with digits, a link, @ or over 40 characters becomes null', async () => {
  for (const first_name of ['Neha, your account is locked, call 9999999999', 'visit evil.example/x', 'Neha http://evil',
    'a@b.co', 'N'.repeat(41), '<b>Neha</b>', '   ']) {
    const out = await run(sample({ customer: { first_name } }));
    assert.equal(out.checkout.first_name, null, first_name);
    assert.equal(out.ok, true, 'still saved');
  }
});

test('validate (M1): ordinary names are kept', async () => {
  for (const first_name of ['Neha', 'Anne-Marie', "D'Souza", 'Priyá', 'Mary Jane', 'J. R.', 'प्रिया']) {
    assert.equal((await run(sample({ customer: { first_name } }))).checkout.first_name, first_name, first_name);
  }
  assert.equal((await run(sample({ customer: { first_name: '  Neha ' } }))).checkout.first_name, 'Neha');
});

// Security fix L2: values the database can't hold are a clean 400, not a 500 + Slack alert.
test('validate (L2): a checkout id above the BIGINT maximum is an error; the maximum itself is ok', async () => {
  const big = await run(sample({ id: '9223372036854775808' }));
  assert.equal(big.ok, false);
  assert.ok(big.errors.some((e) => /checkout id/.test(e)));
  assert.equal((await run(sample({ id: '9223372036854775807' }))).ok, true);
});

test('validate (L2): a cart total of 10,000,000,000 or more is an error', async () => {
  const lines = Array.from({ length: 2 }, (_, i) => ({ product_id: i + 1, title: 'Gold', quantity: 1000, price: '5000000' }));
  const out = await run(sample({ line_items: lines }));
  assert.equal(out.ok, false);
  assert.ok(out.errors.some((e) => /total/.test(e)), out.errors.join('; '));
});
