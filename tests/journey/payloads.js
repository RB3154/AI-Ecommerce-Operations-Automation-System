'use strict';
// Phase 6 customer journey: fresh ids for each run and the requests the journey sends.
// Everything is made up and marked as a test: the order has "test": true, the customer is journey-<run>@example.com.
const crypto = require('node:crypto');

// Module 2b only understands order numbers made of digits (#1–12 digits), so journey orders are #9 + 7 digits.
function makeRun(now = Date.now()) {
  const runId = now.toString(36) + crypto.randomBytes(2).toString('hex');
  const seven = String(crypto.randomInt(0, 1e7)).padStart(7, '0');
  return {
    runId,
    email: `journey-${runId}@example.com`,
    orderId: `77${String(now).slice(-13).padStart(13, '0')}`,       // 15 digits, unique per millisecond
    customerId: `79${String(now).slice(-13).padStart(13, '0')}`,
    orderNumber: `#9${seven}`,
    webhookId: `journey-${runId}-order`,
  };
}

const istNow = (d = new Date()) => {
  const s = new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 19);
  return `${s}+05:30`;
};

// One pair of Stride Lite Running Shoes, ₹2,499, paid and already shipped (Module 3a only accepts returns of
// paid, fulfilled orders). Shaped like tests/sample-payloads/shopify-orders-create.json.
function orderPayload(run, product = { sku: 'FTW-RS-005', title: 'Stride Lite Running Shoes', price: '2499.00', productId: 8000000005, variantId: 4400000005 }) {
  const at = istNow();
  return {
    id: Number(run.orderId),
    admin_graphql_api_id: `gid://shopify/Order/${run.orderId}`,
    name: run.orderNumber,
    order_number: Number(run.orderNumber.slice(1)),
    email: run.email,
    created_at: at,
    updated_at: at,
    currency: 'INR',
    subtotal_price: product.price,
    total_tax: '0.00',
    total_discounts: '0.00',
    total_price: product.price,
    financial_status: 'paid',
    fulfillment_status: 'fulfilled',
    test: true,
    customer: { id: Number(run.customerId), email: run.email, first_name: 'Priya', last_name: 'Journey' },
    line_items: [{ id: Number(run.orderId) + 1, product_id: product.productId, variant_id: product.variantId, sku: product.sku,
      title: product.title, quantity: 1, price: product.price }],
    shipping_address: { first_name: 'Priya', last_name: 'Journey', address1: '1 Test Street', city: 'Pune', province: 'Maharashtra',
      zip: '411001', country: 'India' },
  };
}

const supportPayload = (run) => ({
  message_id: `journey-${run.runId}-support`,
  session_id: `journey-${run.runId}`,
  customer_email: run.email,
  message: `Where is my order ${run.orderNumber}?`,
  channel: 'webhook',
});

const returnPayload = (run, sku = 'FTW-RS-005') => ({
  request_reference: `journey-${run.runId}-return`,
  customer_email: run.email,
  order_number: run.orderNumber,
  sku,
  reason: 'The sole of the left shoe arrived torn',
  requested_resolution: 'refund',
  additional_info: 'Phase 6 customer journey test',
});

module.exports = { makeRun, orderPayload, supportPayload, returnPayload, istNow };
