// Module 3a · Return requests
// n8n node: "Check eligibility" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// The rule engine. CODE decides the status and the amount; the AI only sorted the reason into a category.
// Input:  the AI item from "Classify reason": { output: { category, confident } }, or { error } if it failed,
//         or (AI off) whatever the false branch of "AI turned on?" passes on.
//         Reads "Validate request" (req), "Get order" (order facts + settings) and "Save request" (row id).
// Output: { request_row_id, category, ai, eligibility_status, rule, eligibility_notes, refund_amount, needs_approval }
//   ai:     'ok' | 'unsure' (AI said confident=false) | 'failed' (error or an answer outside the 5) | 'off'
//   rule:   which rule decided (first match wins, in the order below)
//   refund_amount: price x quantity of the returned line, ONLY from the order data, only for refunds.
//                  Nothing the AI returns is ever used for money.

const CATEGORIES = ['damaged', 'incorrect_product', 'not_as_described', 'changed_mind', 'other'];
const DAY_MS = 24 * 60 * 60 * 1000;

const req = $('Validate request').first().json.req;
const order = $('Get order').first().json;
const request_row_id = $('Save request').first().json.request_row_id;

// --- 1. What did the AI say? Only a known category and a yes/no are kept.
const aiOn = String($env.AI_PROVIDER || '').toLowerCase() === 'groq';
const out = $input.first().json.output;
let ai = 'off';
let category = null;
if (aiOn) {
  if (out && typeof out === 'object' && CATEGORIES.includes(out.category)) {
    category = out.category;
    ai = out.confident === true ? 'ok' : 'unsure';
  } else {
    ai = 'failed';
  }
}

// --- 2. The rules, in order. The first one that matches decides.
const window = Number(order.return_window_days) || 30;
const ageDays = Math.floor((Date.now() - new Date(order.order_created_at).getTime()) / DAY_MS);
const payment = order.payment_status;
const fulfilment = order.fulfillment_status;

const RULES = [
  { rule: 'payment_refunded_or_voided', status: 'ineligible', when: ['refunded', 'voided'].includes(payment),
    note: 'This order was already refunded or cancelled.' },
  { rule: 'payment_not_paid', status: 'ineligible', when: ['pending', 'authorized'].includes(payment),
    note: 'This order has not been paid yet.' },
  { rule: 'not_shipped', status: 'ineligible', when: fulfilment === 'unfulfilled',
    note: 'This order has not shipped yet; please contact support to cancel it instead.' },
  { rule: 'past_window', status: 'ineligible', when: ageDays > window,
    note: `Ordered ${ageDays} days ago; the return window is ${window} days.` },
  { rule: 'partial_order', status: 'needs_human_review', when: payment === 'partially_refunded' || fulfilment === 'partial',
    note: 'Part of this order was already refunded or shipped separately; a team member must check it.' },
  { rule: 'ai_unsure', status: 'needs_human_review', when: ai !== 'ok' || category === 'other',
    note: 'The reason could not be sorted with confidence; a team member must read it.' },
  { rule: 'eligible', status: 'eligible_for_review', when: true,
    note: `Ordered ${ageDays} days ago, paid and delivered; within the ${window}-day window.` },
];
const verdict = RULES.find((r) => r.when);

// --- 3. The amount: from the order line only, rounded to paise.
let refund_amount = null;
if (req.requested_resolution === 'refund' && order.line) {
  refund_amount = Math.round(Number(order.line.price) * Number(order.line.quantity) * 100) / 100;
}

return [{
  json: {
    request_row_id,
    category,
    ai,
    eligibility_status: verdict.status,
    rule: verdict.rule,
    eligibility_notes: verdict.note,
    refund_amount,
    needs_approval: verdict.status !== 'ineligible',
  },
}];
