'use strict';
// Phase 6 customer journey: the pure checks the runner applies after each step (no network, no database).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeRun } = require('./payloads');
const { checkOrder, checkDuplicate, checkSupport, checkReturn, checkRefund, checkReport } = require('./checks');

const run = { runId: 'abc123', email: 'journey-abc123@example.com', orderNumber: '#91234567', orderId: '771234567890123' };
const order = { id: 501, order_number: '#91234567', is_simulated: true, customer_id: 77 };
const customer = { id: 77, email: 'journey-abc123@example.com' };

test('makeRun: unique ids, numeric order number 2b can read, run id in the email', () => {
  const r = makeRun(1765400000000);
  assert.match(r.orderNumber, /^#9\d{7}$/);
  assert.match(r.orderId, /^\d{15}$/);
  assert.ok(r.email.includes(r.runId));
  assert.equal(r.webhookId, `journey-${r.runId}-order`);
});

test('checkOrder: exactly one simulated order with the run number, owned by the run customer', () => {
  assert.equal(checkOrder([order], [customer], run).ok, true);
  assert.equal(checkOrder([], [customer], run).ok, false);
  assert.equal(checkOrder([order, { ...order, id: 502 }], [customer], run).ok, false);
  assert.equal(checkOrder([{ ...order, is_simulated: false }], [customer], run).ok, false);
  assert.equal(checkOrder([{ ...order, customer_id: 9 }], [customer], run).ok, false);
});

test('checkDuplicate: same delivery again → 200 duplicate and still one order', () => {
  assert.equal(checkDuplicate({ status: 200, json: { status: 'duplicate' } }, [order]).ok, true);
  assert.equal(checkDuplicate({ status: 200, json: { status: 'accepted' } }, [order]).ok, false);
  assert.equal(checkDuplicate({ status: 200, json: { status: 'duplicate' } }, [order, order]).ok, false);
});

test('checkSupport: order question answered with THIS order, not escalated', () => {
  const conv = { detected_intent: 'order_inquiry', conversation_status: 'answered' };
  assert.equal(checkSupport([conv], 'Your order #91234567 has been fulfilled.', run).ok, true);
  assert.equal(checkSupport([{ ...conv, conversation_status: 'escalated' }], 'We will get back to you.', run).ok, false);
  assert.equal(checkSupport([{ ...conv, detected_intent: 'product_inquiry' }], 'Order #91234567 …', run).ok, false);
});

test('checkSupport: a reply naming another order number fails (no leaking other orders)', () => {
  const conv = { detected_intent: 'order_inquiry', conversation_status: 'answered' };
  const r = checkSupport([conv], 'Your order #91234567 is fine, and #1005 is unfulfilled.', run);
  assert.equal(r.ok, false);
  assert.match(r.detail, /1005/);
});

test('checkReturn: only this order\'s return counts, waiting for a human', () => {
  const older = { order_id: 300, eligibility_status: 'eligible_for_review', approval_status: 'pending' };
  const mine = { order_id: 501, eligibility_status: 'eligible_for_review', approval_status: 'pending' };
  assert.equal(checkReturn([older, mine], order).ok, true);
  assert.equal(checkReturn([older], order).ok, false);
  assert.equal(checkReturn([{ ...mine, eligibility_status: 'needs_human_review' }], order).ok, true);
  assert.equal(checkReturn([{ ...mine, eligibility_status: 'ineligible', approval_status: 'not_requested' }], order).ok, false);
});

test('checkRefund: approved, simulated, SIM- reference, ₹2,499 from code; pending is "not decided"', () => {
  const done = { order_id: 501, approval_status: 'approved', refund_status: 'simulated', refund_reference: 'SIM-12-ab12cd34', refund_amount: '2499.00' };
  assert.equal(checkRefund([done], order).ok, true);
  assert.deepEqual(checkRefund([{ ...done, approval_status: 'pending', refund_status: 'not_started', refund_reference: null }], order),
    { ok: false, detail: 'not decided' });
  assert.equal(checkRefund([{ ...done, refund_status: 'refunded' }], order).ok, false);
  assert.equal(checkRefund([{ ...done, refund_amount: '2000.00' }], order).ok, false);
  assert.equal(checkRefund([{ ...done, approval_status: 'rejected', refund_status: 'not_started' }], order).ok, false);
});

test('checkReport: today\'s numbers went up by the journey order and its refund', () => {
  const before = { orders: 3, refund_amount: 898 };
  assert.equal(checkReport(before, { orders: 4, refund_amount: 3397 }, 2499).ok, true);
  assert.equal(checkReport(before, { orders: 3, refund_amount: 3397 }, 2499).ok, false);
  assert.equal(checkReport(before, { orders: 4, refund_amount: 898 }, 2499).ok, false);
  assert.equal(checkReport({ orders: 0, refund_amount: null }, { orders: 1, refund_amount: 2499 }, 2499).ok, true);
});

test('final review I1: checkSupport names a Groq outage plainly (ai_unavailable), so it is not read as a wrong answer', () => {
  const r = checkSupport([{ detected_intent: null, conversation_status: 'escalated', escalation_reason: 'ai_unavailable' }], 'Thanks for your message.', run);
  assert.equal(r.ok, false);
  assert.match(r.detail, /AI unavailable/);
});

test('final review minor 3: checkSupport fails when the reply contains an email address that is not the journey customer\'s', () => {
  const conv = { detected_intent: 'order_inquiry', conversation_status: 'answered' };
  const r = checkSupport([conv], 'Order #91234567 is fulfilled. Contact kavya.reddy@example.com.', run);
  assert.equal(r.ok, false);
  assert.match(r.detail, /another email/);
  assert.equal(checkSupport([conv], 'Order #91234567 is fulfilled; we wrote to journey-abc123@example.com.', run).ok, true);
});
