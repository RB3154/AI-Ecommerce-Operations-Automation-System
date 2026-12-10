'use strict';
// Tests for code-nodes/module-3a-return-requests/06-check-eligibility.js (the rule engine).
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-3a-return-requests/06-check-eligibility.js';
const NOW = new Date('2026-12-10T06:00:00Z');
const daysAgo = (d) => new Date(NOW.getTime() - d * 86400000).toISOString();
const SHOES = { product_id: 8000000005, sku: 'FTW-RS-005', title: 'Stride Lite Running Shoes', quantity: 1, price: 2499 };

async function run({ ai = { output: { category: 'damaged', confident: true } }, aiProvider = 'groq', order = {}, req = {} } = {}) {
  const out = await runCodeNode(FILE, {
    input: [ai],
    env: { AI_PROVIDER: aiProvider },
    now: NOW,
    nodes: {
      'Validate request': { json: { req: { request_reference: 'test-rr-1', requested_resolution: 'refund', reason: 'torn', ...req } } },
      'Get order': { json: { payment_status: 'paid', fulfillment_status: 'fulfilled', order_created_at: daysAgo(12),
        return_window_days: 30, line: SHOES, ...order } },
      'Save request': { json: { request_row_id: 77, save_result: 'new' } },
    },
  });
  return out[0];
}

test('eligibility: paid, fulfilled, 12 days, damaged → eligible_for_review, amount 2499, needs approval', async () => {
  const r = await run();
  assert.deepEqual(r, { request_row_id: 77, category: 'damaged', ai: 'ok', eligibility_status: 'eligible_for_review',
    rule: 'eligible', eligibility_notes: r.eligibility_notes, refund_amount: 2499, needs_approval: true });
  assert.match(r.eligibility_notes, /12 days ago/);
});

test('eligibility: 2 × 449 → amount 898', async () => {
  const r = await run({ order: { line: { ...SHOES, quantity: 2, price: 449 } } });
  assert.equal(r.refund_amount, 898);
});

test('eligibility: amount is rounded to 2 decimals', async () => {
  const r = await run({ order: { line: { ...SHOES, quantity: 3, price: 33.335 } } });
  assert.equal(r.refund_amount, 100.01);
});

test('eligibility: each ineligible rule with its code', async () => {
  const cases = [
    [{ payment_status: 'voided' }, 'payment_refunded_or_voided'],
    [{ payment_status: 'refunded' }, 'payment_refunded_or_voided'],
    [{ payment_status: 'pending' }, 'payment_not_paid'],
    [{ payment_status: 'authorized' }, 'payment_not_paid'],
    [{ fulfillment_status: 'unfulfilled' }, 'not_shipped'],
    [{ order_created_at: daysAgo(31) }, 'past_window'],
  ];
  for (const [order, rule] of cases) {
    const r = await run({ order });
    assert.equal(r.eligibility_status, 'ineligible', rule);
    assert.equal(r.rule, rule);
    assert.equal(r.needs_approval, false);
    assert.ok(r.eligibility_notes.length > 10);
  }
});

test('eligibility: exactly 30 days is still inside the window', async () => {
  assert.equal((await run({ order: { order_created_at: daysAgo(30) } })).eligibility_status, 'eligible_for_review');
});

test('eligibility: past-window note names the age and the window', async () => {
  const r = await run({ order: { order_created_at: daysAgo(41) } });
  assert.equal(r.eligibility_notes, 'Ordered 41 days ago; the return window is 30 days.');
});

test('eligibility: a failed payment rule wins over the window rule', async () => {
  assert.equal((await run({ order: { payment_status: 'pending', order_created_at: daysAgo(40) } })).rule, 'payment_not_paid');
});

test('eligibility: partially_refunded payment or partial fulfilment → needs_human_review', async () => {
  for (const order of [{ payment_status: 'partially_refunded' }, { fulfillment_status: 'partial' }]) {
    const r = await run({ order });
    assert.equal(r.eligibility_status, 'needs_human_review');
    assert.equal(r.rule, 'partial_order');
    assert.equal(r.needs_approval, true);
  }
});

test('eligibility: AI error, AI off, not confident, category other → needs_human_review', async () => {
  const cases = [
    [{ ai: { error: 'Groq timed out' } }, 'failed', null],
    [{ ai: {}, aiProvider: 'none' }, 'off', null],
    [{ ai: { output: { category: 'damaged', confident: false } } }, 'unsure', 'damaged'],
    [{ ai: { output: { category: 'other', confident: true } } }, 'ok', 'other'],
  ];
  for (const [args, ai, category] of cases) {
    const r = await run(args);
    assert.equal(r.eligibility_status, 'needs_human_review', ai);
    assert.equal(r.rule, 'ai_unsure');
    assert.equal(r.ai, ai);
    assert.equal(r.category, category);
  }
});

test('eligibility: AI category outside the 5 → needs_human_review, category null', async () => {
  const r = await run({ ai: { output: { category: 'refund_now', confident: true } } });
  assert.equal(r.eligibility_status, 'needs_human_review');
  assert.equal(r.category, null);
  assert.equal(r.ai, 'failed');
});

test('eligibility: amount ignores AI output', async () => {
  const r = await run({ ai: { output: { category: 'damaged', confident: true, amount: 50000, refund_amount: 50000 } } });
  assert.equal(r.refund_amount, 2499);
});

test('eligibility: exchange → amount null, still needs approval', async () => {
  const r = await run({ req: { requested_resolution: 'exchange' } });
  assert.equal(r.refund_amount, null);
  assert.equal(r.needs_approval, true);
});

test('eligibility: changed_mind is eligible for review (the approver checks the condition)', async () => {
  const r = await run({ ai: { output: { category: 'changed_mind', confident: true } } });
  assert.equal(r.eligibility_status, 'eligible_for_review');
});

test('eligibility: an ineligible request still keeps the AI category', async () => {
  const r = await run({ order: { fulfillment_status: 'unfulfilled' } });
  assert.equal(r.category, 'damaged');
});
