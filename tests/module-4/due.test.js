'use strict';
// Tests for the 4b per-cart SQL (real database, as ecommerce_app, rolled back):
//   02-find-due-carts.sql   (no params)
//   03-claim-reminder.sql   ($1 cart_row_id, $2 attempt_number)
//   07-record-result.sql    ($1 message_row_id, $2 cart_row_id, $3 status, $4 writer, $5 subject, $6 body, $7 error ('' = none))
const test = require('node:test');
const assert = require('node:assert/strict');
const { queryFileTop: queryFile } = require('../module-3/pg-top');
const { testCartSetup, testMessageSetup, settingSetup } = require('./fixtures');

const DIR = 'code-nodes/module-4b-recovery-check/';
const testRows = (rows) => rows.filter((r) => r.checkout_id >= 3300009200 && r.checkout_id < 3300009300);
const findDue = (setup) => testRows(queryFile(DIR + '02-find-due-carts.sql', { setup }));
const CART = (id = 3300009201) => ({ sql: `(SELECT id FROM abandoned_carts WHERE checkout_id = ${id})` });
const MSG = (id = 3300009201, attempt = 1) => ({ sql: `(SELECT m.id FROM abandoned_cart_messages m JOIN abandoned_carts c ON c.id = m.cart_id
  WHERE c.checkout_id = ${id} AND m.attempt_number = ${attempt})` });

// ---------------------------------------------------------------- find due
test('find-due: a 25-hour-old consenting cart is due, attempt 1, previous_opening null', () => {
  const rows = findDue(testCartSetup({ checkoutId: 3300009201, hoursAgo: 25, nextDueHoursAgo: 1 }));
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.attempt_number, 1);
  assert.equal(r.email, 'neha.kapoor@example.com');
  assert.equal(r.first_name, 'Neha');
  assert.equal(r.cart_value, 7499);
  assert.equal(r.currency, 'INR');
  assert.equal(r.recovery_url, 'https://mock-store.local/checkouts/recover/test-3300009201');
  assert.equal(r.previous_opening, null);
  assert.equal(r.line_items[0].title, 'Fitness Smartwatch');
  assert.equal(typeof r.cart_row_id, 'number');
});

test('find-due: a cart not due yet is not returned', () => {
  assert.equal(findDue(testCartSetup({ checkoutId: 3300009201, hoursAgo: 5, nextDueHoursAgo: -19 })).length, 0);
});

test('find-due: no consent, no email, or a closed cart is not due', () => {
  assert.equal(findDue(testCartSetup({ checkoutId: 3300009201, consent: false })).length, 0);
  assert.equal(findDue(testCartSetup({ checkoutId: 3300009201, email: null, guest: true })).length, 0);
  assert.equal(findDue(testCartSetup({ checkoutId: 3300009201, status: 'exhausted' })).length, 0);
});

test('find-due: no cart with 2 attempts is ever due', () => {
  assert.equal(findDue(testCartSetup({ checkoutId: 3300009201, status: 'contacted', attempts: 2, nextDueHoursAgo: 5 })).length, 0);
});

test('find-due: a guest cart uses the email kept in checkout_data', () => {
  const rows = findDue(testCartSetup({ checkoutId: 3300009201, email: 'guest.shopper@example.org', guest: true, firstName: null }));
  assert.equal(rows[0].email, 'guest.shopper@example.org');
  assert.equal(rows[0].first_name, null);
});

test('find-due: previous_opening only from a sent reminder 1', () => {
  const base = testCartSetup({ checkoutId: 3300009201, hoursAgo: 49, status: 'contacted', attempts: 1, lastContactedHoursAgo: 25 });
  const sent = findDue(base + testMessageSetup({ status: 'sent' }));
  assert.equal(sent[0].attempt_number, 2);
  assert.equal(sent[0].previous_opening, 'Hi Neha, your cart is saved.');
  const failed = findDue(testCartSetup({ checkoutId: 3300009201, hoursAgo: 49, status: 'pending', attempts: 1 })
    + testMessageSetup({ status: 'failed' }));
  assert.equal(failed[0].attempt_number, 2);
  assert.equal(failed[0].previous_opening, null);
});

test('find-due: oldest first and at most max_carts_per_run', () => {
  const setup = settingSetup('max_carts_per_run', 2)
    + 'UPDATE abandoned_carts SET accepts_marketing = false WHERE checkout_id NOT BETWEEN 3300009200 AND 3300009299;\n'
    + testCartSetup({ checkoutId: 3300009201, nextDueHoursAgo: 1 })
    + testCartSetup({ checkoutId: 3300009202, email: 'rohan.gupta@example.com', nextDueHoursAgo: 3 })
    + testCartSetup({ checkoutId: 3300009203, email: 'arjun.mehta@example.com', nextDueHoursAgo: 2 });
  assert.deepEqual(findDue(setup).map((r) => r.checkout_id), [3300009202, 3300009203]);
});

// ---------------------------------------------------------------- claim
test('claim: first claim is claimed; a second claim of the same reminder returns claimed false', () => {
  const first = queryFile(DIR + '03-claim-reminder.sql', { params: [CART(), '1'], setup: testCartSetup() });
  assert.equal(first[0].claimed, true);
  assert.equal(typeof first[0].message_row_id, 'number');
  assert.equal(first[0].attempt_number, 1);
  assert.equal(first[0].email, 'neha.kapoor@example.com');
  assert.equal(first[0].cart_value, 7499);
  assert.equal(first[0].line_items[0].title, 'Fitness Smartwatch');
  assert.equal(first[0].is_simulated, true);
  const second = queryFile(DIR + '03-claim-reminder.sql', { params: [CART(), '1'], setup: testCartSetup() + testMessageSetup({ status: 'sending' }) });
  assert.equal(second[0].claimed, false);
  assert.equal(second[0].message_row_id, null);
});

test('claim: a failed reminder 1 is never claimed again', () => {
  const r = queryFile(DIR + '03-claim-reminder.sql', { params: [CART(), '1'], setup: testCartSetup() + testMessageSetup({ status: 'failed' }) });
  assert.equal(r[0].claimed, false);
});

// ---------------------------------------------------------------- record result
const cartAfter = `SELECT c.recovery_status, c.recovery_attempts, c.last_contacted_at IS NOT NULL AS contacted,
  round(extract(epoch FROM c.next_follow_up_at - now()) / 3600)::int AS next_in_hours,
  m.status AS message_status, m.writer, m.subject, m.sent_at IS NOT NULL AS has_sent_at, m.error_message
  FROM abandoned_carts c JOIN abandoned_cart_messages m ON m.cart_id = c.id WHERE c.checkout_id = 3300009201 ORDER BY m.attempt_number DESC LIMIT 1`;
const record = (setup, status, attempt = 1, error = '') => queryFile(DIR + '07-record-result.sql', {
  params: [MSG(3300009201, attempt), CART(), status, 'ai', 'You left something in your cart', 'Hi Neha', error], setup, after: cartAfter });

test('record: sent reminder 1 makes the cart contacted, attempts 1, next in 24 h, sent_at set', () => {
  const { rows, after } = record(testCartSetup() + testMessageSetup({ status: 'sending' }), 'sent');
  assert.equal(rows[0].message_status, 'sent');
  assert.equal(rows[0].recovery_status, 'contacted');
  assert.deepEqual(after[0], { recovery_status: 'contacted', recovery_attempts: 1, contacted: true, next_in_hours: 24,
    message_status: 'sent', writer: 'ai', subject: 'You left something in your cart', has_sent_at: true, error_message: null });
});

test('record: failed reminder counts and schedules the next one', () => {
  const { after } = record(testCartSetup() + testMessageSetup({ status: 'sending' }), 'failed', 1, 'SMTP connection refused');
  assert.deepEqual(after[0], { recovery_status: 'pending', recovery_attempts: 1, contacted: false, next_in_hours: 24,
    message_status: 'failed', writer: 'ai', subject: 'You left something in your cart', has_sent_at: false,
    error_message: 'SMTP connection refused' });
});

test('record: reminder 2 leaves no next reminder', () => {
  const setup = testCartSetup({ status: 'contacted', attempts: 1, lastContactedHoursAgo: 25 })
    + testMessageSetup({ status: 'sent' }) + testMessageSetup({ attempt: 2, status: 'sending' });
  const { after } = record(setup, 'sent', 2);
  assert.equal(after[0].recovery_attempts, 2);
  assert.equal(after[0].next_in_hours, null);
});

test('record: a message not in sending changes nothing', () => {
  const { rows, after } = record(testCartSetup() + testMessageSetup({ status: 'sent' }), 'failed', 1, 'late');
  assert.equal(rows.length, 0);
  assert.equal(after[0].message_status, 'sent');
  assert.equal(after[0].recovery_attempts, 0);
});
