// SUB · Shopify Webhook Guard → "Verify Shopify signature"
// Shopify signs every webhook: base64( HMAC-SHA256(raw request body, webhook secret) ).
// We recompute it from the RAW bytes (re-serialised JSON would not match) and compare in constant time.
// Input: the Webhook node's item (headers + body + the raw body as binary "data"), plus caller_execution_id
// (the calling run's n8n execution id, added by the caller's "Add run number" node; passed on to the claim).
const crypto = require('crypto');

const item = $input.first();
const h = item.json.headers || {};
const secret = $env.SHOPIFY_WEBHOOK_SECRET;
const webhookId = h['x-shopify-webhook-id'] || null;
const topic = h['x-shopify-topic'] || null;
const signature = h['x-shopify-hmac-sha256'] || null;

let reason = null;
if (!secret) {
  reason = 'SHOPIFY_WEBHOOK_SECRET is not configured, so every webhook is refused (fail closed)';
} else if (!signature) {
  reason = 'Missing X-Shopify-Hmac-Sha256 header';
} else if (!webhookId || !topic) {
  reason = 'Missing X-Shopify-Webhook-Id or X-Shopify-Topic header';
} else if (!item.binary || !item.binary.data) {
  reason = 'Raw body not available (Webhook node needs the Raw Body option)';
} else {
  const raw = await this.helpers.getBinaryDataBuffer(0, 'data');
  const expected = crypto.createHmac('sha256', secret).update(raw).digest();
  const given = Buffer.from(String(signature), 'base64');
  const ok = given.length === expected.length && crypto.timingSafeEqual(given, expected);
  if (!ok) reason = 'Signature does not match (not sent by our Shopify store, or the body was altered)';
}

return [{
  json: {
    signature_ok: reason === null,
    reason,
    webhook_id: webhookId,
    topic,
    shop_domain: h['x-shopify-shop-domain'] || null,
    headers: h,
    body: item.json.body ?? null,
    caller_execution_id: item.json.caller_execution_id ?? null,
  },
}];
