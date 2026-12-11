'use strict';
// HTTP calls to the local n8n webhooks, the way Shopify and the website would make them.
const crypto = require('node:crypto');

const { localBase } = require('./local');
const { assertMockMode } = require('./env');

const BASE = localBase(process.env.N8N_BASE || 'http://localhost:5679');

const shopifySignature = (rawBody, secret) => crypto.createHmac('sha256', secret).update(rawBody).digest('base64');

// n8n answers 404 when a production webhook's workflow is not published.
const notPublishedError = (status, path) => (status === 404 ? new Error(`Not published: ${path}`) : null);

async function postRaw(path, raw, headers) {
  const res = await fetch(BASE + path, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', ...headers },
    signal: AbortSignal.timeout(180000) });
  const text = await res.text();
  const e = notPublishedError(res.status, path);
  if (e) throw e;
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, json, text };
}

const postJson = (path, body, headers = {}) => postRaw(path, JSON.stringify(body), headers);

// Signs the exact bytes it sends (re-serialising would change them).
async function postShopify(path, payload, { topic, webhookId, secret }) {
  assertMockMode();
  const raw = JSON.stringify(payload);
  return postRaw(path, raw, {
    'X-Shopify-Topic': topic,
    'X-Shopify-Webhook-Id': webhookId,
    'X-Shopify-Hmac-Sha256': shopifySignature(raw, secret),
    'X-Shopify-Shop-Domain': 'mock-store.myshopify.com',
    'X-Shopify-API-Version': '2026-10',
    'User-Agent': 'Shopify-Webhook-Simulator (mock mode)',
  });
}

module.exports = { BASE, shopifySignature, notPublishedError, postJson, postShopify };
