'use strict';
// Shopify live demo: pure helpers used by scripts/shopify-demo.js (no network, no Docker here).
// Design: docs/superpowers/specs/2026-12-11-shopify-live-store-design.md

// The three Shopify topics our workflows listen to: GraphQL enum name + n8n webhook path.
const TOPICS = Object.freeze({
  'orders/create': { gql: 'ORDERS_CREATE', path: 'shopify/orders-create' },
  'inventory_levels/update': { gql: 'INVENTORY_LEVELS_UPDATE', path: 'shopify/inventory-levels-update' },
  'checkouts/create': { gql: 'CHECKOUTS_CREATE', path: 'shopify/checkouts-create' },
});

// "--topics a,b" -> ['a','b']; nothing -> orders/create only (Phase A).
function parseTopics(arg) {
  const list = String(arg || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) return ['orders/create'];
  for (const t of list) if (!TOPICS[t]) throw new Error(`Unknown topic "${t}" (known: ${Object.keys(TOPICS).join(', ')})`);
  return [...new Set(list)];
}

// The quick tunnel prints its random https URL in the log; api.trycloudflare.com is the provisioning endpoint.
function findTunnelUrl(logText) {
  const found = String(logText || '').match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/g);
  return found ? found[found.length - 1] : null;
}

const webhookUrl = (tunnelUrl, topic) => `${tunnelUrl.replace(/\/+$/, '')}/webhook/${TOPICS[topic].path}`;

function isTunnelUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname.endsWith('.trycloudflare.com');
  } catch {
    return false;
  }
}

// existing: [{id, topic, url}] from Shopify; desired: [{topic, url}] (GraphQL topic names).
// Only subscriptions pointing at a trycloudflare URL are ours to delete; anything else is left alone.
function planSubscriptions(existing, desired) {
  const toDelete = [];
  const keep = [];
  const toCreate = [];
  const wanted = new Set(desired.map((d) => `${d.topic} ${d.url}`));
  const kept = new Set();
  for (const s of existing) {
    const key = `${s.topic} ${s.url}`;
    if (wanted.has(key) && !kept.has(key)) { keep.push(s.id); kept.add(key); }
    else if (isTunnelUrl(s.url)) toDelete.push(s.id);
  }
  for (const d of desired) if (!kept.has(`${d.topic} ${d.url}`)) toCreate.push(d);
  return { toDelete, toCreate, keep };
}

function redact(text, secrets) {
  let out = String(text);
  for (const s of secrets) if (s) out = out.split(String(s)).join('[redacted]');
  return out;
}

function modeWarning(envMode, containerMode) {
  const e = envMode || 'mock';
  const c = containerMode || 'mock';
  if (e === c) return null;
  if (e === 'live') return `.env says APP_MODE=live but n8n is running with "${c}": restart n8n (docker compose up -d n8n) or real orders are saved as simulated.`;
  return `n8n is running with APP_MODE=${c} but .env says "${e}": the mock senders read .env, so they may still send while n8n saves rows as real. Restart n8n.`;
}

// Polls the cloudflared log until the URL appears; sleep/clock are injectable for tests.
async function waitForTunnelUrl(readLog, { timeoutMs = 45000, intervalMs = 1000,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = Date.now } = {}) {
  const start = clock();
  for (;;) {
    const url = findTunnelUrl(await readLog());
    if (url) return url;
    if (clock() - start >= timeoutMs) throw new Error(`Tunnel URL did not appear within ${timeoutMs / 1000} s`);
    await sleep(intervalMs);
  }
}

// The tunnel makes the webhooks public, so the Guard's secret must be the real Shopify one (never printed here).
const PLACEHOLDERS = new Set(['change-me', 'changeme', 'secret', 'test']);
function liveSecretProblem(env) {
  const w = env.SHOPIFY_WEBHOOK_SECRET;
  if (!w) return 'SHOPIFY_WEBHOOK_SECRET is not set in .env';
  if (PLACEHOLDERS.has(w.toLowerCase())) return 'SHOPIFY_WEBHOOK_SECRET is still a placeholder: set it to the app\'s client secret';
  if (w !== env.SHOPIFY_CLIENT_SECRET) return 'SHOPIFY_WEBHOOK_SECRET must equal SHOPIFY_CLIENT_SECRET (Shopify signs webhooks with the client secret); restart n8n after changing it';
  return null;
}

// F-1 (review 2026-12-11): n8n reads SHOPIFY_WEBHOOK_SECRET when its container is created, so .env can be ahead of
// what the Guard really checks with. runningSecret = the value inside the n8n container (null = n8n not running).
function runningSecretProblem(envSecret, runningSecret) {
  if (runningSecret === null || runningSecret === undefined) return 'n8n is not running: start it first (docker compose up -d n8n)';
  if (runningSecret === '') return 'n8n has no SHOPIFY_WEBHOOK_SECRET: restart n8n so it picks up .env (docker compose up -d n8n)';
  if (runningSecret !== envSecret) return 'the running n8n uses a different SHOPIFY_WEBHOOK_SECRET than .env: restart n8n so it picks up .env (docker compose up -d n8n)';
  return null;
}

module.exports = { TOPICS, parseTopics, findTunnelUrl, webhookUrl, isTunnelUrl, planSubscriptions, redact, modeWarning, waitForTunnelUrl, liveSecretProblem, runningSecretProblem };
