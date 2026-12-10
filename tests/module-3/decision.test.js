'use strict';
// Tests for code-nodes/module-3b-refund-decision/01-check-link.js, 02-find-link.sql, 03-build-page.js,
// 04-validate-decision.js
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { runCodeNode } = require('./harness');
const { queryFile } = require('../module-2/pg');
const { testOrderSetup, testRequestSetup, testLinkSetup } = require('./fixtures');

const D = 'code-nodes/module-3b-refund-decision/';
const TOKEN = 'A'.repeat(20) + '_-' + 'b'.repeat(21);          // 43 url-safe characters
const HASH = crypto.createHash('sha256').update(TOKEN).digest('hex');

// ---------- 01-check-link.js
const check = async (query) => (await runCodeNode(D + '01-check-link.js', { input: [{ headers: {}, query, body: {} }] }))[0];

test('check-link: valid token + approve → ok and the right hash', async () => {
  assert.deepEqual(await check({ token: TOKEN, action: 'approve' }), { ok: true, action: 'approve', token: TOKEN, token_hash: HASH });
  assert.equal((await check({ token: TOKEN, action: 'reject' })).action, 'reject');
});

test('check-link: bad token or action rejected before SQL', async () => {
  for (const query of [{ token: TOKEN.slice(1), action: 'approve' }, { token: TOKEN.slice(1) + '+', action: 'approve' },
    { token: TOKEN, action: 'refund' }, { token: TOKEN }, {}, { token: [TOKEN, TOKEN], action: 'approve' }]) {
    const r = await check(query);
    assert.equal(r.ok, false, JSON.stringify(query));
    assert.equal(r.token_hash, '');
  }
});

// ---------- 02-find-link.sql
const FIND = D + '02-find-link.sql';
const setup = (link = {}, req = {}) => testOrderSetup() + testRequestSetup(req) + testLinkSetup({ hash: HASH, ...link });

test('find-link: valid link → summary row for the page', () => {
  const rows = queryFile(FIND, { params: [HASH], setup: setup() });
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.deepEqual(Object.keys(r).sort(), ['additional_info', 'category', 'currency', 'customer_first_name', 'decision_base_url',
    'eligibility_notes', 'eligibility_status', 'order_number', 'product_title', 'quantity', 'refund_amount', 'request_reference',
    'request_row_id', 'requested_resolution', 'return_reason'].sort());
  assert.equal(r.return_reason, 'test reason');   // the customer's own words (security review M1)
  assert.equal(r.customer_first_name, 'Priya');
  assert.equal(r.order_number, '#T6001');
  assert.equal(r.product_title, 'Stride Lite Running Shoes');
  assert.equal(r.refund_amount, 2499);
  assert.equal(r.decision_base_url, 'http://localhost:5679');
});

test('find-link: expired, used or unknown hash → no row', () => {
  assert.deepEqual(queryFile(FIND, { params: [HASH], setup: setup({ expiresIn: "interval '-1 minute'" }) }), []);
  assert.deepEqual(queryFile(FIND, { params: [HASH], setup: setup({ used: true }) }), []);
  assert.deepEqual(queryFile(FIND, { params: ['d'.repeat(64)], setup: setup() }), []);
});

test('find-link: request no longer pending → no row', () => {
  assert.deepEqual(queryFile(FIND, { params: [HASH], setup: setup({}, { approval: 'approved' }) }), []);
});

// ---------- 03-build-page.js
const SUMMARY = { request_row_id: 77, request_reference: 'test-rr-1', customer_first_name: 'Priya', order_number: '#T6001',
  product_title: 'Stride Lite Running Shoes', quantity: 1, category: 'damaged', requested_resolution: 'refund',
  eligibility_status: 'eligible_for_review', eligibility_notes: 'Ordered 12 days ago, paid and delivered; within the 30-day window.',
  refund_amount: 2499, currency: 'INR', decision_base_url: 'http://localhost:5679',
  return_reason: 'The sole arrived torn', additional_info: 'Photo sent by email' };
const page = async (action, summary = SUMMARY) => (await runCodeNode(D + '03-build-page.js', {
  input: [summary || {}],
  nodes: { 'Check link': { json: { ok: true, action, token: TOKEN, token_hash: HASH } } },
}))[0];

test('page: approve page shows the amount, the simulated banner and a form posting to the absolute URL', async () => {
  const r = await page('approve');
  assert.equal(r.valid, true);
  assert.match(r.html, /Approve this refund\?/);
  assert.match(r.html, /₹2,499/);
  assert.match(r.html, /Simulated: no real money moves/);
  assert.match(r.html, /<form method="POST" action="http:\/\/localhost:5679\/webhook\/refund-decision">/);
  assert.match(r.html, new RegExp(`<input type="hidden" name="token" value="${TOKEN}">`));
  assert.match(r.html, /<input type="hidden" name="action" value="approve">/);
  assert.match(r.html, /name="name"[^>]*required/);
  assert.doesNotMatch(r.html, /name="reason"[^>]*required/);
});

test('page: reject page requires a reason', async () => {
  const r = await page('reject');
  assert.match(r.html, /Reject this return\?/);
  assert.match(r.html, /name="reason"[^>]*required/);
});

test('page: values are HTML-escaped', async () => {
  const r = await page('approve', { ...SUMMARY, product_title: '<script>alert(1)</script>', eligibility_notes: '"quoted" & <b>' });
  assert.doesNotMatch(r.html, /<script>alert/);
  assert.match(r.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(r.html, /&quot;quoted&quot; &amp; &lt;b&gt;/);
});

test("page: shows the customer's words, escaped, above the AI's guess (security review M1)", async () => {
  const r = await page('approve', { ...SUMMARY, return_reason: 'Socks are fine <b>refund</b> me "now"', additional_info: '' });
  assert.match(r.html, /Customer's words/);
  assert.match(r.html, /Socks are fine &lt;b&gt;refund&lt;\/b&gt; me &quot;now&quot;/);
  assert.match(r.html, /AI's guess/);
  assert.ok(r.html.indexOf("Customer's words") < r.html.indexOf("AI's guess"));
  assert.doesNotMatch(r.html, /Extra details/);   // empty additional_info is left out
  const withInfo = await page('approve');
  assert.match(withInfo.html, /Extra details<\/dt><dd>Photo sent by email/);
});

test('page: invalid page reveals nothing', async () => {
  const r = await page('approve', null);
  assert.equal(r.valid, false);
  assert.match(r.html, /This link is no longer valid\./);
  assert.doesNotMatch(r.html, /#T6001|Priya|2,499|<form|token/);
});

test('page: a link that failed the format check is invalid even with a summary', async () => {
  const [r] = await runCodeNode(D + '03-build-page.js', { input: [SUMMARY],
    nodes: { 'Check link': { json: { ok: false, action: '', token: '', token_hash: '' } } } });
  assert.equal(r.valid, false);
});

// ---------- 04-validate-decision.js
const decide = async (body) => (await runCodeNode(D + '04-validate-decision.js', { input: [{ headers: {}, query: {}, body }] }))[0];

test('validate-decision: approve with a name is ok', async () => {
  assert.deepEqual(await decide({ token: TOKEN, action: 'approve', name: '  Asha ', reason: '' }),
    { ok: true, errors: [], decision: 'approved', decided_by: 'Asha', notes: '', token_hash: HASH });
});

test('validate-decision: reject needs a reason', async () => {
  assert.deepEqual((await decide({ token: TOKEN, action: 'reject', name: 'Asha', reason: ' ' })).errors, ['A reason for the customer is required when rejecting']);
  const ok = await decide({ token: TOKEN, action: 'reject', name: 'Asha', reason: 'Worn outdoors' });
  assert.equal(ok.decision, 'rejected');
  assert.equal(ok.notes, 'Worn outdoors');
});

test('validate-decision: name required, lengths enforced, bad link refused', async () => {
  assert.deepEqual((await decide({ token: TOKEN, action: 'approve', name: '' })).errors, ['Your name is required']);
  assert.deepEqual((await decide({ token: TOKEN, action: 'approve', name: 'x'.repeat(101) })).errors, ['Your name is too long (max 100)']);
  assert.deepEqual((await decide({ token: TOKEN, action: 'reject', name: 'A', reason: 'x'.repeat(501) })).errors, ['The reason is too long (max 500)']);
  const bad = await decide({ token: 'nope', action: 'approve', name: 'A' });
  assert.deepEqual(bad.errors, ['This link is not valid']);
  assert.equal(bad.token_hash, '');
});
