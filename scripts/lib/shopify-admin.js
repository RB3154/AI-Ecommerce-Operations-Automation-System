'use strict';
// Shopify Admin API client for the live demo: access token + webhook subscriptions. Nothing else.
// Docs (checked 2026-12-11):
//   token:  https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens (client credentials grant, 24 h)
//   hooks:  https://shopify.dev/docs/api/admin-graphql/latest/mutations/webhookSubscriptionCreate (field "uri")
// Secrets are never printed: every error message goes through redact().
const { redact } = require('./shopify-live');

const API_VERSION = '2026-10';
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

const Q_LIST = `query($topics: [WebhookSubscriptionTopic!]) {
  webhookSubscriptions(first: 100, topics: $topics) { edges { node { id topic uri } } } }`;
const M_CREATE = `mutation($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
  webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
    webhookSubscription { id topic uri } userErrors { field message } } }`;
const M_DELETE = `mutation($id: ID!) {
  webhookSubscriptionDelete(id: $id) { deletedWebhookSubscriptionId userErrors { field message } } }`;

function createAdmin({ shopDomain, clientId, clientSecret, apiVersion = API_VERSION, fetchImpl = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  // Refuse anything but a plain *.myshopify.com host, so the client secret is never sent elsewhere.
  if (!SHOP_RE.test(String(shopDomain || ''))) throw new Error('SHOPIFY_STORE_DOMAIN must look like name.myshopify.com');
  let token = null;
  let expiresAt = 0;
  const fail = (msg) => new Error(redact(msg, [clientSecret, clientId, token]));

  async function request(url, init) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15000) });
      if (res.status === 429 && attempt < 2) {
        const wait = Number(res.headers.get('retry-after'));
        await sleep(Number.isFinite(wait) ? wait * 1000 : 2000);
        continue;
      }
      return res;
    }
  }

  async function getToken() {
    if (token && Date.now() < expiresAt - 60000) return token;
    const res = await request(`https://${shopDomain}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString(),
    });
    // The body is not echoed: it may repeat the credentials.
    if (!res.ok) throw fail(`Shopify token request to ${shopDomain} failed with HTTP ${res.status} (check the client ID/secret and that the app is installed)`);
    const j = await res.json();
    token = j.access_token;
    expiresAt = Date.now() + Number(j.expires_in || 0) * 1000;
    return token;
  }

  async function gql(query, variables) {
    const t = await getToken();
    const res = await request(`https://${shopDomain}/admin/api/${apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': t },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw fail(`Shopify Admin API on ${shopDomain} answered HTTP ${res.status}`);
    const j = await res.json();
    if (j.errors) throw fail(`Shopify Admin API error: ${j.errors.map((e) => e.message).join('; ')}`);
    return j.data;
  }

  const userErrors = (r) => {
    if (r?.userErrors?.length) throw fail(r.userErrors.map((e) => e.message).join('; '));
    return r;
  };

  return {
    getToken,
    async listSubscriptions(gqlTopics) {
      const d = await gql(Q_LIST, { topics: gqlTopics });
      return d.webhookSubscriptions.edges.map(({ node }) => ({ id: node.id, topic: node.topic, url: node.uri }));
    },
    async createSubscription(gqlTopic, url) {
      const d = await gql(M_CREATE, { topic: gqlTopic, webhookSubscription: { uri: url } });
      return userErrors(d.webhookSubscriptionCreate).webhookSubscription.id;
    },
    async deleteSubscription(id) {
      const d = await gql(M_DELETE, { id });
      userErrors(d.webhookSubscriptionDelete);
    },
  };
}

module.exports = { createAdmin, API_VERSION };
