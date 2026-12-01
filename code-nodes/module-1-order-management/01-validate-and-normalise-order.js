// Module 1 · Order Management, Stage 2
// n8n node: "Validate & normalise order" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Checks the webhook body BEFORE anything is stored, and turns it into one clean "order" object.
// Output: { valid, errors, warnings, order, guard }
// Shopify sends money as strings ("2948.00") and IDs as numbers.

const g = $input.first().json;               // the webhook item (later: the guard's output)
const h = g.headers || {};
const o = g.body || {};
const topic = g.topic ?? h['x-shopify-topic'];
const webhookId = g.webhook_id ?? h['x-shopify-webhook-id'] ?? null;
const errors = [];
const warnings = [];

if (topic !== 'orders/create') errors.push(`Unexpected topic "${topic}" (this endpoint only accepts orders/create)`);

const isId = (v) => /^\d{1,19}$/.test(String(v ?? ''));
const money = (v) => (/^\d{1,13}(\.\d{1,2})?$/.test(String(v ?? '').trim()) ? Number(v) : NaN);
const clean = (v, max = 200) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);

if (!isId(o.id)) errors.push('Missing or invalid order id');

const email = String(o.email || o.customer?.email || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Missing or invalid customer email');

const total = money(o.total_price);
if (Number.isNaN(total)) errors.push(`total_price must be a non-negative amount (got "${o.total_price}")`);

const currency = String(o.currency || '').toUpperCase();
if (!/^[A-Z]{3}$/.test(currency)) errors.push('Missing or invalid currency');

const PAYMENT = ['pending', 'authorized', 'partially_paid', 'paid', 'partially_refunded', 'refunded', 'voided'];
if (!PAYMENT.includes(o.financial_status)) errors.push(`Unknown financial_status "${o.financial_status}"`);

const FULFILMENT = ['unfulfilled', 'partial', 'fulfilled', 'restocked'];
const fulfillment = o.fulfillment_status ?? 'unfulfilled';        // Shopify sends null for unfulfilled
if (!FULFILMENT.includes(fulfillment)) errors.push(`Unknown fulfillment_status "${o.fulfillment_status}"`);

const rawItems = Array.isArray(o.line_items) ? o.line_items : [];
if (rawItems.length === 0) errors.push('Order has no line items');
const items = rawItems.map((li, i) => {
  const qty = Number(li.quantity);
  const price = money(li.price);
  if (!Number.isInteger(qty) || qty < 1) errors.push(`Line ${i + 1}: quantity must be a whole number >= 1`);
  if (Number.isNaN(price)) errors.push(`Line ${i + 1}: invalid price "${li.price}"`);
  if (!clean(li.title)) errors.push(`Line ${i + 1}: missing title`);
  return {
    product_id: isId(li.product_id) ? String(li.product_id) : null,
    variant_id: isId(li.variant_id) ? String(li.variant_id) : null,
    sku: clean(li.sku, 64),
    title: clean(li.title),
    quantity: qty,
    price: Number.isNaN(price) ? null : price.toFixed(2),
    line_total: Number.isNaN(price) || !Number.isInteger(qty) ? null : (price * qty).toFixed(2),
  };
});

// Cross-check (warning only): do the line items add up to Shopify's subtotal?
if (errors.length === 0 && o.subtotal_price !== undefined) {
  const lineSum = items.reduce((s, li) => s + Number(li.line_total), 0);
  const subtotal = money(o.subtotal_price);
  if (!Number.isNaN(subtotal) && Math.abs(lineSum - subtotal) > 0.01) {
    warnings.push(`Line items add up to ${lineSum.toFixed(2)} but subtotal_price is ${subtotal.toFixed(2)}`);
  }
}

if (errors.length) {
  return [{ json: { valid: false, errors, warnings, guard: g } }];
}

const c = o.customer || {};
const ship = o.shipping_address || null;
const fullName = clean([c.first_name, c.last_name].filter(Boolean).join(' ')) ||
                 clean([ship?.first_name, ship?.last_name].filter(Boolean).join(' ')) ||
                 email.split('@')[0];
const placedAt = !Number.isNaN(Date.parse(o.created_at)) ? new Date(o.created_at).toISOString() : new Date().toISOString();
const isSimulated = ($env.APP_MODE || 'mock') !== 'live';

// Keep only the fields we need (no browser IP, card details, marketing data, etc.)
const shipping = ship ? {
  name: clean([ship.first_name, ship.last_name].filter(Boolean).join(' ')) || clean(ship.name),
  address1: clean(ship.address1), address2: clean(ship.address2), city: clean(ship.city),
  province: clean(ship.province), zip: clean(ship.zip, 20), country: clean(ship.country),
} : null;

const order = {
  shopify_order_id: String(o.id),
  order_number: clean(o.name, 32) || (o.order_number ? `#${o.order_number}` : `#${o.id}`),
  customer: {
    shopify_customer_id: isId(c.id) ? String(c.id) : null,
    name: fullName,
    first_name: clean(c.first_name, 60) || fullName.split(' ')[0],
    email,
    phone: clean(c.phone || o.phone, 32),
  },
  total_amount: total.toFixed(2),
  currency,
  payment_status: o.financial_status,
  fulfillment_status: fulfillment,
  placed_at: placedAt,
  is_simulated: isSimulated,
  line_items: items,
  shipping_address: shipping,
};
order.order_data = {
  source: isSimulated ? 'simulated_webhook' : 'shopify_webhook',
  webhook_id: webhookId,
  shop_domain: g.shop_domain ?? h['x-shopify-shop-domain'] ?? null,
  shopify_test_flag: o.test === true,
  subtotal_price: o.subtotal_price ?? null,
  total_tax: o.total_tax ?? null,
  total_discounts: o.total_discounts ?? null,
  line_items: items,
  shipping_address: shipping,
};

return [{ json: { valid: true, errors: [], warnings, order, guard: g } }];
