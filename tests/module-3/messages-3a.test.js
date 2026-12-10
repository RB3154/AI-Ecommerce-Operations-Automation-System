'use strict';
// Tests for code-nodes/module-3a-return-requests/09-build-messages.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-3a-return-requests/09-build-messages.js';
const APPROVE = 'http://localhost:5679/webhook/refund-decision?token=TOKEN&action=approve';
const REJECT = 'http://localhost:5679/webhook/refund-decision?token=TOKEN&action=reject';
const linkItem = (over = {}) => ({ request_row_id: 77, category: 'damaged', ai: 'ok', eligibility_status: 'eligible_for_review',
  rule: 'eligible', eligibility_notes: 'Ordered 12 days ago, paid and delivered; within the 30-day window.', refund_amount: 2499,
  needs_approval: true, token_hash: 'h'.repeat(64), expires_at: '2026-12-17T06:00:00.000Z', approve_url: APPROVE, reject_url: REJECT, ...over });
const INELIGIBLE = { eligibility_status: 'ineligible', rule: 'past_window', needs_approval: false,
  eligibility_notes: 'Ordered 41 days ago; the return window is 30 days.', token_hash: '', expires_at: '', approve_url: '', reject_url: '' };

async function run(over = {}, req = {}) {
  const [r] = await runCodeNode(FILE, {
    input: [{ request_row_id: 77, eligibility_status: 'eligible_for_review', approval_status: 'pending' }],
    nodes: {
      'Make approval link': { json: linkItem(over) },
      'Get order': { json: { customer_first_name: 'Priya', customer_email: 'priya.sharma@example.com', order_number: '#1001',
        currency: 'INR', line: { sku: 'FTW-RS-005', title: 'Stride Lite Running Shoes', quantity: 1, price: 2499 } } },
      'Validate request': { json: { req: { request_reference: 'test-rr-1', reason: 'The sole arrived torn', requested_resolution: 'refund', ...req } } },
    },
  });
  return r;
}

test('messages: needs-approval email is received + review, never says refunded/approved or an amount', async () => {
  const r = await run();
  assert.equal(r.email.to, 'priya.sharma@example.com');
  assert.equal(r.email.subject, 'We received your return request for order #1001');
  assert.match(r.email.text, /^Hi Priya,/);
  assert.match(r.email.text, /Stride Lite Running Shoes/);
  assert.match(r.email.text, /team member will review/);
  assert.doesNotMatch(r.email.text, /refunded|approved|₹|2,?499/i);
});

test('messages: ineligible email gives the rule sentence', async () => {
  const r = await run(INELIGIBLE);
  assert.equal(r.email.subject, 'About your return request for order #1001');
  assert.match(r.email.text, /Ordered 41 days ago; the return window is 30 days\./);
  assert.doesNotMatch(r.email.text, /refunded|approved|₹/i);
});

test('messages: Slack has both links only when a decision is needed; amount formatted ₹2,499 (simulated)', async () => {
  const r = await run();
  assert.match(r.slack_text, /^🔄 Return request test-rr-1 · order #1001 · Stride Lite Running Shoes ×1/);
  assert.match(r.slack_text, /Amount \(simulated\): ₹2,499/);
  assert.ok(r.slack_text.includes(`<${APPROVE}|✅ Approve>`));
  assert.ok(r.slack_text.includes(`<${REJECT}|❌ Reject>`));
  const no = await run(INELIGIBLE);
  assert.doesNotMatch(no.slack_text, /Approve|Reject|webhook/);
  assert.match(no.slack_text, /No action needed \(ineligible\)\./);
});

test('messages: large amounts use Indian grouping, paise kept', async () => {
  assert.match((await run({ refund_amount: 123456.5 })).slack_text, /₹1,23,456\.50/);
});

test('messages: exchange has no amount line', async () => {
  const r = await run({ refund_amount: null }, { requested_resolution: 'exchange' });
  assert.doesNotMatch(r.slack_text, /Amount/);
  assert.match(r.slack_text, /Wants: exchange/);
});

test('messages: customer text in Slack is escaped and cut to 200 chars', async () => {
  const r = await run({}, { reason: '<!channel> & <http://evil|click> ' + 'x'.repeat(300), request_reference: 'ref<b>' });
  assert.doesNotMatch(r.slack_text, /<!channel>|<http:\/\/evil/);
  assert.match(r.slack_text, /&lt;!channel&gt; &amp; &lt;http:\/\/evil\|click&gt;/);
  assert.match(r.slack_text, /ref&lt;b&gt;/);
  const reasonLine = r.slack_text.split('\n').find((l) => l.startsWith('Reason:'));
  assert.ok(reasonLine.length <= 'Reason: ""'.length + 200 + 30, reasonLine.length);
  assert.match(reasonLine, /…"$/);
});

test('messages: reply body', async () => {
  assert.deepEqual((await run()).reply_body, { status: 'received', request_reference: 'test-rr-1',
    eligibility_status: 'eligible_for_review', message: 'We received your return request. A team member will review it and email you.',
    simulated: true });
  assert.equal((await run(INELIGIBLE)).reply_body.message,
    'Your return request is not eligible: Ordered 41 days ago; the return window is 30 days.');
});
