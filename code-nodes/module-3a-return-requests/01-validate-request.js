// Module 3a · Return requests
// n8n node: "Validate request" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Checks the return request BEFORE anything is looked up or stored, and turns it into one clean "req" object.
// Input:  the Webhook item { headers, params, query, body }.
//         Body: request_reference, customer_email, order_number, sku, reason, requested_resolution (required);
//               additional_info (optional).
// Output: { ok, errors, req }  ok = no errors. Later nodes read req (never the raw body).
// customer_email comes from the store's website (the logged-in customer). The order is only found when the
// order number AND this email match, so a customer can never open someone else's order.

const MAX_REFERENCE = 200;     // request_reference: the duplicate key, stored in a column
const MAX_ORDER_NUMBER = 20;
const MAX_SKU = 50;
const MAX_TEXT = 1000;         // reason and additional_info, after trimming
const RESOLUTIONS = ['refund', 'exchange', 'store_credit'];

const raw = $input.first().json.body;
const b = raw && typeof raw === 'object' ? raw : {};
const text = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const errors = [];

// A required text field: missing, too long, or fine.
function required(name, value, max) {
  if (!value) errors.push(`${name} is required`);
  else if (value.length > max) errors.push(`${name} is too long (max ${max})`);
  return value;
}

const request_reference = required('request_reference', text(b.request_reference), MAX_REFERENCE);

const customer_email = text(b.customer_email).toLowerCase();
if (!customer_email) errors.push('customer_email is required');
else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email) || customer_email.length > 254) {
  errors.push('customer_email is not a valid email');
}

// "1001", "#1001", "t3001" -> "#1001" / "#T3001" (the store's own format; #T... are test orders)
let order_number = text(b.order_number).toUpperCase();
if (order_number && !order_number.startsWith('#')) order_number = `#${order_number}`;
if (!text(b.order_number)) errors.push('order_number is required');
else if (order_number.length > MAX_ORDER_NUMBER) errors.push(`order_number is too long (max ${MAX_ORDER_NUMBER})`);
else if (!/^#T?\d{1,10}$/.test(order_number)) errors.push('order_number is not valid');

const sku = required('sku', text(b.sku).toUpperCase(), MAX_SKU);
const reason = required('reason', text(b.reason), MAX_TEXT);

const requested_resolution = text(b.requested_resolution).toLowerCase();
if (!requested_resolution) errors.push('requested_resolution is required');
else if (!RESOLUTIONS.includes(requested_resolution)) {
  errors.push(`requested_resolution must be one of ${RESOLUTIONS.join(', ')}`);
}

const additional_info = text(b.additional_info);
if (additional_info.length > MAX_TEXT) errors.push(`additional_info is too long (max ${MAX_TEXT})`);

return [{
  json: {
    ok: errors.length === 0,
    errors,
    req: { request_reference, customer_email, order_number, sku, reason, requested_resolution, additional_info },
  },
}];
