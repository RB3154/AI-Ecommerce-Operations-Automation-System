'use strict';
// Shared SQL fixtures for the Module 3 tests. Everything runs inside the test's BEGIN ... ROLLBACK.

// Prices of the seeded products the tests use (from mock-data/products.json).
const LINES = {
  shoes: { product_id: 8000000005, variant_id: 4400000005, sku: 'FTW-RS-005', title: 'Stride Lite Running Shoes', quantity: 1, price: 2499 },
  sneakers: { product_id: 8000000008, variant_id: 4400000008, sku: 'FTW-SN-008', title: 'Everyday Sneakers', quantity: 1, price: 1999 },
  socks2: { product_id: 8000000015, variant_id: 4400000015, sku: 'ACC-SK-015', title: 'Running Socks (3-pack)', quantity: 2, price: 449 },
};

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;

// Inserts a test order for an existing customer (by email). number '#T6001' -> shopify_order_id 9900009001.
function testOrderSetup({ number = '#T6001', email = 'priya.sharma@example.com', hoursAgo = 24 * 12,
  payment = 'paid', fulfillment = 'fulfilled', lines = [LINES.shoes] } = {}) {
  const total = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const id = 9900000000 + Number(number.replace(/\D/g, ''));
  return `INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, payment_status, fulfillment_status,
                              order_data, is_simulated, created_at)
    SELECT ${id}, ${q(number)}, c.id, ${total}, ${q(payment)}, ${q(fulfillment)},
           jsonb_build_object('order_number', ${q(number)}, 'line_items', ${q(JSON.stringify(lines))}::jsonb), true,
           now() - make_interval(hours => ${hoursAgo})
    FROM customers c WHERE lower(c.email) = ${q(email)};\n`;
}

// Inserts a return request for one line of an order (by order number and SKU).
function testRequestSetup({ ref = 'test-rr-1', number = '#T6001', sku = 'FTW-RS-005', resolution = 'refund',
  eligibility = 'eligible_for_review', approval = 'pending', refund = 'not_started', amount = 2499 } = {}) {
  return `INSERT INTO return_requests (request_reference, order_id, customer_id, product_id, return_reason, requested_resolution,
                                       eligibility_status, approval_status, refund_status, refund_amount)
    SELECT ${q(ref)}, o.id, o.customer_id, p.id, 'test reason', ${q(resolution)}, ${q(eligibility)}, ${q(approval)},
           ${q(refund)}, ${amount === null ? 'NULL' : amount}
    FROM orders o, products p WHERE o.order_number = ${q(number)} AND p.sku = ${q(sku)};\n`;
}

// Inserts the link for a request. expiresIn / used are SQL fragments.
function testLinkSetup({ ref = 'test-rr-1', hash = 'a'.repeat(64), expiresIn = "interval '7 days'", used = false } = {}) {
  return `INSERT INTO refund_decision_links (return_request_id, token_hash, expires_at, used_at)
    SELECT id, ${q(hash)}, now() + ${expiresIn}, ${used ? 'now()' : 'NULL'} FROM return_requests WHERE request_reference = ${q(ref)};\n`;
}

module.exports = { LINES, testOrderSetup, testRequestSetup, testLinkSetup };
