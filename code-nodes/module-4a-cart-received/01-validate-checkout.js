// Module 4a · Cart received, Stage 2
// n8n node: "Validate checkout" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs on the "process" output of "Route by verdict" (so the Shopify signature is already verified).
//
// Checks the checkouts/create body BEFORE anything is stored, and cleans it.
// The cart value is computed HERE from quantity x price (never taken from Shopify's total or the AI).
// Output: { ok, errors, completed, guard, checkout }
// Bad email / URL / name are not errors: they become null (the cart is still saved, it just can't be emailed).

const g = $input.first().json;               // the guard's output: { verdict, webhook_id, topic, body, event_row_id, ... }
const b = g.body || {};
const errors = [];

const MAX_ID_DIGITS = 20;
const MAX_LINES = 50;
const MAX_QTY = 1000;
const MAX_PRICE = 10000000;
const MAX_TITLE = 200;
const MAX_NAME = 40;
const MAX_BIGINT = 9223372036854775807n;    // checkout_id is a BIGINT
const MAX_TOTAL_PAISE = 1000000000000;       // cart_value NUMERIC(12,2) holds less than 10,000,000,000
const MAX_EMAIL = 254;
const MAX_URL = 2000;
const FUTURE_SLACK_MS = 5 * 60 * 1000;      // a date up to 5 minutes ahead is clock drift; more is ignored

if (g.topic && g.topic !== 'checkouts/create') {
  errors.push(`Unexpected topic "${g.topic}" (this endpoint only accepts checkouts/create)`);
}

const idText = String(b.id ?? '');
if (!new RegExp(`^\\d{1,${MAX_ID_DIGITS}}$`).test(idText) || BigInt(idText || '0') > MAX_BIGINT) {
  errors.push('Missing or invalid checkout id');
}

const optId = (v) => (/^\d{1,20}$/.test(String(v ?? '')) ? String(v) : null);
const text = (v, max) => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t.slice(0, max);
};

// Line items: each needs a title, a whole quantity 1..1000 and a price 0..10,000,000.
const lines = [];
const raw = Array.isArray(b.line_items) ? b.line_items : [];
if (raw.length === 0) errors.push('The checkout has no line items');
else if (raw.length > MAX_LINES) errors.push(`Too many line items (${raw.length}, max ${MAX_LINES})`);
else {
  raw.forEach((li, i) => {
    const n = i + 1;
    const title = text(li && li.title, MAX_TITLE);
    const qty = li ? li.quantity : undefined;
    const price = Number(li ? li.price : NaN);
    if (!title) errors.push(`Line item ${n}: title is missing`);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) errors.push(`Line item ${n}: quantity must be a whole number 1-${MAX_QTY}`);
    if (li == null || li.price === null || li.price === '' || !Number.isFinite(price) || price < 0 || price > MAX_PRICE) {
      errors.push(`Line item ${n}: price must be 0-${MAX_PRICE}`);
    }
    lines.push({
      product_id: optId(li && li.product_id), variant_id: optId(li && li.variant_id),
      sku: text(li && li.sku, 50), title, quantity: qty, price,
    });
  });
}

// Money in whole paise, so 0.1 + 0.2 style float errors cannot creep into the total.
const paise = lines.reduce((sum, l) => sum + Math.round(l.quantity * l.price * 100), 0);
const cartValue = Math.round(paise) / 100;
if (paise >= MAX_TOTAL_PAISE) errors.push('The cart total is too large (10,000,000,000 or more)');

// Security fix M1: the first name is typed by the shopper and printed in the email ("Hi <name>"), so it is kept only
// if it looks like a name: letters (any language), spaces, . ' - and at most 40 characters. No digits, links, @ or
// markup. Anything else becomes null, and the email says "Hi there".
const nameRaw = typeof (b.customer && b.customer.first_name) === 'string' ? b.customer.first_name.trim() : '';
const firstName = nameRaw.length <= MAX_NAME && /^\p{L}[\p{L}\p{M} .'’-]*$/u.test(nameRaw) ? nameRaw : null;

const emailRaw = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
const email = emailRaw.length <= MAX_EMAIL && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : null;

const url = typeof b.abandoned_checkout_url === 'string' ? b.abandoned_checkout_url.trim() : '';
const recoveryUrl = url.length <= MAX_URL && /^https?:\/\//i.test(url) ? url : null;

// Shopify marks "currency" deprecated and says to use presentment_currency (the shopper's currency).
const isCode = (v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const currency = isCode(b.presentment_currency) ? b.presentment_currency : (isCode(b.currency) ? b.currency : 'INR');

// When was the cart left? Shopify's updated_at (last activity), else created_at, else now.
const now = Date.now();
const pickDate = (...vals) => {
  for (const v of vals) {
    const t = typeof v === 'string' ? Date.parse(v) : NaN;
    if (Number.isFinite(t) && t <= now + FUTURE_SLACK_MS) return new Date(t).toISOString();
    if (Number.isFinite(t)) return new Date(now).toISOString();   // far in the future: not trusted
  }
  return new Date(now).toISOString();
};

return [{
  json: {
    ok: errors.length === 0,
    errors,
    completed: b.completed_at !== null && b.completed_at !== undefined && b.completed_at !== '',
    guard: g,
    checkout: {
      checkout_id: errors.some((e) => e.includes('checkout id')) ? null : idText,
      email,
      first_name: firstName,
      accepts_marketing: b.buyer_accepts_marketing === true,     // only a real true counts as consent
      recovery_url: recoveryUrl,
      currency,
      abandoned_at: pickDate(b.updated_at, b.created_at),
      line_items: lines,
      cart_value: cartValue,
      is_simulated: ($env.APP_MODE || 'mock') !== 'live',
    },
  },
}];
