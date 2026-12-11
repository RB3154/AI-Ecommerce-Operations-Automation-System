'use strict';
// Shopify live demo: pure helpers (no network, no Docker).
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../scripts/lib/shopify-live');

const T1 = 'https://calm-river-1234.trycloudflare.com';
const T0 = 'https://old-lake-9999.trycloudflare.com';

test('parseTopics: defaults to orders/create only', () => {
  assert.deepEqual(L.parseTopics(), ['orders/create']);
  assert.deepEqual(L.parseTopics(''), ['orders/create']);
});

test('parseTopics: comma list of known topics', () => {
  assert.deepEqual(L.parseTopics('orders/create,inventory_levels/update'), ['orders/create', 'inventory_levels/update']);
});

test('parseTopics: unknown topic is refused', () => {
  assert.throws(() => L.parseTopics('orders/paid'), /Unknown topic "orders\/paid"/);
});

test('findTunnelUrl: reads the quick-tunnel URL from the cloudflared log', () => {
  const log = `INF Requesting new quick Tunnel on trycloudflare.com...\nINF |  ${T1}  |\n`;
  assert.equal(L.findTunnelUrl(log), T1);
});

test('findTunnelUrl: takes the last URL, ignores the provisioning API, null when absent', () => {
  assert.equal(L.findTunnelUrl(`${T0}\n...\n${T1}`), T1);
  assert.equal(L.findTunnelUrl('POST https://api.trycloudflare.com/tunnel failed'), null);
  assert.equal(L.findTunnelUrl('nothing yet'), null);
});

test('webhookUrl: tunnel + /webhook/ + the topic path', () => {
  assert.equal(L.webhookUrl('https://a.trycloudflare.com', 'orders/create'), 'https://a.trycloudflare.com/webhook/shopify/orders-create');
});

test('isTunnelUrl: only https *.trycloudflare.com', () => {
  assert.equal(L.isTunnelUrl(`${T0}/webhook/shopify/orders-create`), true);
  assert.equal(L.isTunnelUrl('http://a.trycloudflare.com/x'), false);
  assert.equal(L.isTunnelUrl('https://trycloudflare.com.evil.com/x'), false);
  assert.equal(L.isTunnelUrl('not a url'), false);
});

const want = (url = T1) => [{ topic: 'ORDERS_CREATE', url: `${url}/webhook/shopify/orders-create` }];
const sub = (id, url, topic = 'ORDERS_CREATE') => ({ id, topic, url });

test('planSubscriptions: nothing registered -> create one', () => {
  assert.deepEqual(L.planSubscriptions([], want()), { toDelete: [], toCreate: want(), keep: [] });
});

test('planSubscriptions: already registered -> keep, create nothing (start twice)', () => {
  const p = L.planSubscriptions([sub('g1', want()[0].url)], want());
  assert.deepEqual(p, { toDelete: [], toCreate: [], keep: ['g1'] });
});

test('planSubscriptions: old tunnel URL -> delete it and create the new one', () => {
  const p = L.planSubscriptions([sub('g0', `${T0}/webhook/shopify/orders-create`)], want());
  assert.deepEqual(p, { toDelete: ['g0'], toCreate: want(), keep: [] });
});

test('planSubscriptions: current + old tunnel -> keep current, delete old', () => {
  const p = L.planSubscriptions([sub('g0', `${T0}/webhook/shopify/orders-create`), sub('g1', want()[0].url)], want());
  assert.deepEqual(p, { toDelete: ['g0'], toCreate: [], keep: ['g1'] });
});

test('planSubscriptions: a non-tunnel subscription is never touched', () => {
  const p = L.planSubscriptions([sub('x', 'https://example.com/hook')], want());
  assert.deepEqual(p, { toDelete: [], toCreate: want(), keep: [] });
});

test('planSubscriptions: stop (nothing desired) deletes every tunnel subscription', () => {
  const p = L.planSubscriptions([sub('g0', `${T0}/a`, 'INVENTORY_LEVELS_UPDATE'), sub('x', 'https://example.com/hook')], []);
  assert.deepEqual(p, { toDelete: ['g0'], toCreate: [], keep: [] });
});

test('redact: hides every non-empty secret', () => {
  assert.equal(L.redact('token shpat_abc and abc', ['shpat_abc', '']), 'token [redacted] and abc');
  assert.equal(L.redact('a secret b secret', ['secret', undefined]), 'a [redacted] b [redacted]');
});

test('modeWarning: none when both match, a hint when they differ', () => {
  assert.equal(L.modeWarning('live', 'live'), null);
  assert.equal(L.modeWarning(undefined, undefined), null);
  assert.match(L.modeWarning('live', 'mock'), /restart n8n/);
  assert.match(L.modeWarning('mock', 'live'), /mock senders/);
});

test('waitForTunnelUrl: resolves once the URL shows up in the log', async () => {
  let reads = 0;
  const readLog = async () => (++reads >= 3 ? `INF | ${T1} |` : 'starting');
  const url = await L.waitForTunnelUrl(readLog, { timeoutMs: 1000, intervalMs: 1, sleep: async () => {} });
  assert.equal(url, T1);
  assert.equal(reads, 3);
});

test('waitForTunnelUrl: gives up after the timeout', async () => {
  let now = 0;
  const sleep = async (ms) => { now += ms; };
  await assert.rejects(
    L.waitForTunnelUrl(async () => 'starting', { timeoutMs: 50, intervalMs: 10, sleep, clock: () => now }),
    /did not appear within/,
  );
});

// Security (manual insecure-defaults check): the public tunnel must never open with a placeholder webhook secret.
test('liveSecretProblem: refuses missing, placeholder, or mismatched webhook secrets; never echoes them', () => {
  const ok = { SHOPIFY_WEBHOOK_SECRET: 'abc123secret', SHOPIFY_CLIENT_SECRET: 'abc123secret' };
  assert.equal(L.liveSecretProblem(ok), null);
  assert.match(L.liveSecretProblem({ SHOPIFY_CLIENT_SECRET: 'x' }), /SHOPIFY_WEBHOOK_SECRET is not set/);
  assert.match(L.liveSecretProblem({ SHOPIFY_WEBHOOK_SECRET: 'change-me', SHOPIFY_CLIENT_SECRET: 'change-me' }), /placeholder/);
  const m = L.liveSecretProblem({ SHOPIFY_WEBHOOK_SECRET: 'old-mock-secret', SHOPIFY_CLIENT_SECRET: 'abc123secret' });
  assert.match(m, /must equal SHOPIFY_CLIENT_SECRET/);
  assert.ok(!m.includes('old-mock-secret') && !m.includes('abc123secret'));
});

test('runningSecretProblem: n8n must be running and use the same webhook secret as .env; never echoes either (F-1)', () => {
  assert.equal(L.runningSecretProblem('abc123secret', 'abc123secret'), null);
  assert.match(L.runningSecretProblem('abc123secret', null), /n8n is not running/);
  assert.match(L.runningSecretProblem('abc123secret', ''), /n8n has no SHOPIFY_WEBHOOK_SECRET/);
  const m = L.runningSecretProblem('abc123secret', 'change-me');
  assert.match(m, /restart n8n/);
  assert.doesNotMatch(m, /abc123secret|change-me/);
});
