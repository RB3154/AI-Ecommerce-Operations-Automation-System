'use strict';
// Shared SQL fixtures for the Module 4 tests. Everything runs inside the test's BEGIN ... ROLLBACK.
// Test-only ids for unit tests: checkout ids 33000092xx, orders #T42xx (33000091xx and #T41xx are the e2e data kept in the database).

const LINES = {
  watch: { product_id: '8000000012', variant_id: '4400000012', sku: 'FIT-SW-012', title: 'Fitness Smartwatch', quantity: 1, price: 7499 },
  socks2: { product_id: '8000000015', variant_id: '4400000015', sku: 'ACC-SK-015', title: 'Running Socks (3-pack)', quantity: 2, price: 449 },
};

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const hours = (h) => `now() - make_interval(hours => ${h})`;

// Inserts a test cart. email: a seeded customer's email links customer_id; guest: true keeps customer_id NULL.
// nextDueHoursAgo: positive = due that many hours ago, negative = due in the future, null = no next reminder.
function testCartSetup({ checkoutId = 3300009201, email = 'neha.kapoor@example.com', guest = false, firstName = 'Neha',
  hoursAgo = 25, status = 'pending', attempts = 0, consent = true, lastContactedHoursAgo = null,
  nextDueHoursAgo = 1, lines = [LINES.watch] } = {}) {
  const value = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const customer = guest || email === null ? 'NULL' : `(SELECT id FROM customers WHERE lower(email) = ${q(email)})`;
  const data = JSON.stringify({ email, first_name: firstName, source: 'test' });
  return `INSERT INTO abandoned_carts (checkout_id, customer_id, cart_value, currency, cart_items, recovery_url, recovery_status,
                                      recovery_attempts, last_contacted_at, next_follow_up_at, checkout_data, is_simulated,
                                      created_at, updated_at, accepts_marketing)
    VALUES (${checkoutId}, ${customer}, ${value}, 'INR', ${q(JSON.stringify(lines))}::jsonb,
            ${q(`https://mock-store.local/checkouts/recover/test-${checkoutId}`)}, ${q(status)}, ${attempts},
            ${lastContactedHoursAgo === null ? 'NULL' : hours(lastContactedHoursAgo)},
            ${nextDueHoursAgo === null ? 'NULL' : hours(nextDueHoursAgo)},
            ${q(data)}::jsonb, true, ${hours(hoursAgo)}, ${hours(hoursAgo)}, ${consent});\n`;
}

// Inserts a reminder message row for a test cart.
function testMessageSetup({ checkoutId = 3300009201, attempt = 1, status = 'sent',
  body = 'Hi Neha, your cart is saved.\n\n- Fitness Smartwatch x 1: ₹7,499' } = {}) {
  return `INSERT INTO abandoned_cart_messages (cart_id, attempt_number, status, writer, subject, body, sent_at)
    SELECT id, ${attempt}, ${q(status)}, 'ai', 'You left something in your cart', ${q(body)},
           ${status === 'sent' ? 'now()' : 'NULL'}
    FROM abandoned_carts WHERE checkout_id = ${checkoutId};\n`;
}

// Inserts a test order. email: a seeded customer (customer_id set) unless guest, then the email is only in order_data.
function testOrderSetup({ number = '#T4201', email = 'neha.kapoor@example.com', guest = false, hoursAgo = 2,
  payment = 'paid', checkoutId = null } = {}) {
  const id = 9900000000 + Number(number.replace(/\D/g, ''));
  const customer = guest ? 'NULL' : `(SELECT id FROM customers WHERE lower(email) = ${q(email)})`;
  const data = { order_number: number, email };
  if (checkoutId !== null) data.checkout_id = checkoutId;
  return `INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, payment_status, order_data, is_simulated, created_at)
    VALUES (${id}, ${q(number)}, ${customer}, 100, ${q(payment)}, ${q(JSON.stringify(data))}::jsonb, true, ${hours(hoursAgo)});\n`;
}

// Changes one key of the abandoned_cart setting inside the test transaction.
function settingSetup(key, value) {
  return `UPDATE settings SET value = jsonb_set(value, ${q(`{${key}}`)}, ${q(JSON.stringify(value))}::jsonb) WHERE key = 'abandoned_cart';\n`;
}

module.exports = { LINES, testCartSetup, testMessageSetup, testOrderSetup, settingSetup };
