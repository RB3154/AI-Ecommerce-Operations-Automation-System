'use strict';
// Phase 6 customer journey: what "passed" means after each step. Pure functions: rows in, { ok, detail } out.
// Every check looks only at rows of THIS run (its order, its email), never at "the newest row".
const ok = (detail) => ({ ok: true, detail });
const fail = (detail) => ({ ok: false, detail });

function checkOrder(orderRows, customerRows, run) {
  const mine = orderRows.filter((o) => o.order_number === run.orderNumber);
  if (mine.length !== 1) return fail(`expected 1 order ${run.orderNumber}, found ${mine.length}`);
  const o = mine[0];
  if (o.is_simulated !== true) return fail('order is not marked simulated');
  const c = customerRows.find((x) => x.id === o.customer_id);
  if (!c || c.email !== run.email) return fail('order is not linked to the journey customer');
  return ok(`order ${o.order_number} saved once (id ${o.id}), simulated, customer ${c.id}`);
}

function checkDuplicate(response, orderRowsAfter) {
  if (response.status !== 200 || response.json?.status !== 'duplicate')
    return fail(`expected HTTP 200 "duplicate", got ${response.status} ${JSON.stringify(response.json)}`);
  if (orderRowsAfter.length !== 1) return fail(`expected still 1 order, found ${orderRowsAfter.length}`);
  return ok('same delivery again → 200 duplicate, still 1 order');
}

function checkSupport(convRows, reply, run) {
  if (convRows.length !== 1) return fail(`expected 1 support conversation, found ${convRows.length}`);
  const c = convRows[0];
  if (c.escalation_reason === 'ai_unavailable') return fail('AI unavailable (Groq down or rate-limited): escalated with the holding reply, not a wrong answer');
  if (c.detected_intent !== 'order_inquiry') return fail(`intent ${c.detected_intent}, expected order_inquiry`);
  if (c.conversation_status !== 'answered') return fail(`status ${c.conversation_status}, expected answered`);
  const digits = run.orderNumber.slice(1);
  const text = String(reply || '');
  if (!text.includes(digits)) return fail('the reply does not name the journey order');
  // Any other "#digits" in the reply is another order number (prices and dates are never written with #).
  const others = [...text.matchAll(/#(\d{1,12})\b/g)].map((m) => m[1]).filter((n) => n !== digits);
  if (others.length) return fail(`the reply names another order: #${others.join(', #')}`);
  const emails = (text.match(/[^\s@<>"'(),;:]+@[^\s@<>"'(),;:]+\.[a-z]{2,}/gi) || []).filter((m) => m.toLowerCase() !== run.email.toLowerCase());
  if (emails.length) return fail('the reply contains another email address');
  return ok('order_inquiry, answered, reply names only the journey order');
}

const forOrder = (rows, order) => rows.filter((r) => Number(r.order_id) === Number(order.id));

function checkReturn(returnRows, order) {
  const mine = forOrder(returnRows, order);
  if (mine.length !== 1) return fail(`expected 1 return for order ${order.order_number}, found ${mine.length}`);
  const r = mine[0];
  if (!['eligible_for_review', 'needs_human_review'].includes(r.eligibility_status))
    return fail(`eligibility ${r.eligibility_status}, expected eligible_for_review`);
  if (r.approval_status !== 'pending') return fail(`approval ${r.approval_status}, expected pending (a human decides)`);
  return ok(`return saved: ${r.eligibility_status}, waiting for a human (approval pending)`);
}

function checkRefund(returnRows, order) {
  const r = forOrder(returnRows, order)[0];
  if (!r) return fail('no return for the journey order');
  if (r.approval_status === 'pending') return fail('not decided');
  if (r.approval_status !== 'approved') return fail(`the return was ${r.approval_status}, not approved`);
  if (r.refund_status !== 'simulated') return fail(`refund_status ${r.refund_status}, expected simulated (mock mode)`);
  if (!/^SIM-/.test(String(r.refund_reference || ''))) return fail('refund reference does not start with SIM-');
  if (Number(r.refund_amount) !== 2499) return fail(`refund amount ${r.refund_amount}, expected 2499.00 (1 × the order price)`);
  return ok(`approved by a person, simulated refund ${r.refund_reference}, ₹${r.refund_amount}`);
}

function checkReport(before, after, refundAmount) {
  const n = (v) => Number(v || 0);
  const dOrders = n(after.orders) - n(before.orders);
  const dRefund = Math.round((n(after.refund_amount) - n(before.refund_amount)) * 100) / 100;
  if (dOrders < 1) return fail(`today's orders went from ${n(before.orders)} to ${n(after.orders)}, expected +1`);
  if (dRefund < refundAmount) return fail(`today's refunds went up by ${dRefund}, expected at least ${refundAmount}`);
  return ok(`today's report numbers: orders +${dOrders}, refunds +₹${dRefund}`);
}

module.exports = { checkOrder, checkDuplicate, checkSupport, checkReturn, checkRefund, checkReport };
