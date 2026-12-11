'use strict';
// Shopify live demo: the Admin API client, tested with a fake fetch (nothing leaves this computer).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdmin, API_VERSION } = require('../../scripts/lib/shopify-admin');

const SHOP = 'demo-store.myshopify.com';
const CID = 'client-id-123';
const CSECRET = 'client-secret-xyz';
const TOKEN = 'shpat_token_456';

// fake fetch: answers in order, records each call
function fakeFetch(answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const a = answers.shift();
    if (!a) throw new Error('unexpected fetch');
    return { ok: a.status >= 200 && a.status < 300, status: a.status, headers: new Map(Object.entries(a.headers || {})),
      text: async () => JSON.stringify(a.body ?? {}), json: async () => a.body ?? {} };
  };
  fn.calls = calls;
  return fn;
}
const tokenOk = { status: 200, body: { access_token: TOKEN, scope: 'read_orders', expires_in: 86399 } };
const admin = (fetchImpl) => createAdmin({ shopDomain: SHOP, clientId: CID, clientSecret: CSECRET, fetchImpl });

test('API_VERSION is pinned', () => assert.equal(API_VERSION, '2026-10'));

test('getToken: client credentials grant to the shop, cached afterwards', async () => {
  const f = fakeFetch([tokenOk]);
  const a = admin(f);
  assert.equal(await a.getToken(), TOKEN);
  assert.equal(await a.getToken(), TOKEN);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, `https://${SHOP}/admin/oauth/access_token`);
  assert.equal(f.calls[0].init.method, 'POST');
  const body = new URLSearchParams(String(f.calls[0].init.body));
  assert.equal(body.get('grant_type'), 'client_credentials');
  assert.equal(body.get('client_id'), CID);
  assert.equal(body.get('client_secret'), CSECRET);
});

test('getToken: a refused request names shop + status, never the credentials', async () => {
  const f = fakeFetch([{ status: 401, body: { error: `invalid client ${CID} ${CSECRET}` } }]);
  await assert.rejects(admin(f).getToken(), (e) => {
    assert.match(e.message, new RegExp(SHOP.replace(/\./g, '\\.')));
    assert.match(e.message, /401/);
    assert.ok(!e.message.includes(CSECRET) && !e.message.includes(CID), e.message);
    return true;
  });
});

test('listSubscriptions: GraphQL with the token header, mapped to {id, topic, url}', async () => {
  const f = fakeFetch([tokenOk, { status: 200, body: { data: { webhookSubscriptions: { edges: [
    { node: { id: 'gid://shopify/WebhookSubscription/1', topic: 'ORDERS_CREATE', uri: 'https://a.trycloudflare.com/webhook/shopify/orders-create' } },
  ] } } } }]);
  const subs = await admin(f).listSubscriptions(['ORDERS_CREATE']);
  assert.deepEqual(subs, [{ id: 'gid://shopify/WebhookSubscription/1', topic: 'ORDERS_CREATE', url: 'https://a.trycloudflare.com/webhook/shopify/orders-create' }]);
  const call = f.calls[1];
  assert.equal(call.url, `https://${SHOP}/admin/api/${API_VERSION}/graphql.json`);
  assert.equal(call.init.headers['X-Shopify-Access-Token'], TOKEN);
  assert.deepEqual(JSON.parse(call.init.body).variables, { topics: ['ORDERS_CREATE'] });
});

test('createSubscription: returns the new id', async () => {
  const f = fakeFetch([tokenOk, { status: 200, body: { data: { webhookSubscriptionCreate: {
    webhookSubscription: { id: 'gid://x/2', topic: 'ORDERS_CREATE', uri: 'https://a.trycloudflare.com/w' }, userErrors: [] } } } }]);
  assert.equal(await admin(f).createSubscription('ORDERS_CREATE', 'https://a.trycloudflare.com/w'), 'gid://x/2');
  assert.deepEqual(JSON.parse(f.calls[1].init.body).variables,
    { topic: 'ORDERS_CREATE', webhookSubscription: { uri: 'https://a.trycloudflare.com/w' } });
});

test('createSubscription: userErrors reject with their message', async () => {
  const f = fakeFetch([tokenOk, { status: 200, body: { data: { webhookSubscriptionCreate: {
    webhookSubscription: null, userErrors: [{ field: ['uri'], message: 'Address is invalid' }] } } } }]);
  await assert.rejects(admin(f).createSubscription('ORDERS_CREATE', 'https://bad'), /Address is invalid/);
});

test('deleteSubscription: sends the id', async () => {
  const f = fakeFetch([tokenOk, { status: 200, body: { data: { webhookSubscriptionDelete: {
    deletedWebhookSubscriptionId: 'gid://x/2', userErrors: [] } } } }]);
  await admin(f).deleteSubscription('gid://x/2');
  assert.deepEqual(JSON.parse(f.calls[1].init.body).variables, { id: 'gid://x/2' });
});

test('GraphQL errors reject, and the token never appears in the message', async () => {
  const f = fakeFetch([tokenOk, { status: 200, body: { errors: [{ message: `Access denied for token ${TOKEN}` }] } }]);
  await assert.rejects(admin(f).listSubscriptions(['ORDERS_CREATE']), (e) => {
    assert.match(e.message, /Access denied/);
    assert.ok(!e.message.includes(TOKEN), e.message);
    return true;
  });
});

test('429 is retried after Retry-After, then succeeds', async () => {
  const f = fakeFetch([tokenOk, { status: 429, headers: { 'retry-after': '0' } },
    { status: 200, body: { data: { webhookSubscriptions: { edges: [] } } } }]);
  assert.deepEqual(await admin(f).listSubscriptions(['ORDERS_CREATE']), []);
  assert.equal(f.calls.length, 3);
});

test('a shop domain that is not *.myshopify.com is refused before any request', () => {
  for (const d of ['evil.com', 'demo.myshopify.com.evil.com', 'https://demo.myshopify.com', '']) {
    assert.throws(() => createAdmin({ shopDomain: d, clientId: CID, clientSecret: CSECRET, fetchImpl: fakeFetch([]) }),
      /SHOPIFY_STORE_DOMAIN must look like name\.myshopify\.com/);
  }
});

// Found on the real store: Shopify refuses the whole query if "topics" names a topic the app has no scope for
// (Phase A has read_orders only). With no topics given, list every subscription of the app instead.
test('listSubscriptions(): without topics, no topics filter is sent', async () => {
  const f = fakeFetch([tokenOk, { status: 200, body: { data: { webhookSubscriptions: { edges: [] } } } }]);
  assert.deepEqual(await admin(f).listSubscriptions(), []);
  assert.deepEqual(JSON.parse(f.calls[1].init.body).variables, {});
});
