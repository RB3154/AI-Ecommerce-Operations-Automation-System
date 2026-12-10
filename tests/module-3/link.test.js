'use strict';
// Tests for code-nodes/module-3a-return-requests/07-make-approval-link.js
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-3a-return-requests/07-make-approval-link.js';
const NOW = new Date('2026-12-10T06:00:00Z');
const verdict = (needs) => ({ request_row_id: 77, category: 'damaged', ai: 'ok',
  eligibility_status: needs ? 'eligible_for_review' : 'ineligible', rule: needs ? 'eligible' : 'past_window',
  eligibility_notes: 'x', refund_amount: needs ? 2499 : null, needs_approval: needs });
const run = (needs) => runCodeNode(FILE, { input: [verdict(needs)], now: NOW, nodes: {
  'Get order': { json: { returns_settings: { link_expiry_days: 7, decision_base_url: 'http://localhost:5679' } } } } });

test('link: token is 43 url-safe chars, hash is its sha256, URLs carry the token, expiry = now + 7 days', async () => {
  const [r] = await run(true);
  const token = new URL(r.approve_url).searchParams.get('token');
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(r.token_hash, crypto.createHash('sha256').update(token).digest('hex'));
  assert.equal(r.approve_url, `http://localhost:5679/webhook/refund-decision?token=${token}&action=approve`);
  assert.equal(r.reject_url, `http://localhost:5679/webhook/refund-decision?token=${token}&action=reject`);
  assert.equal(r.expires_at, '2026-12-17T06:00:00.000Z');
  assert.equal(r.refund_amount, 2499);   // the verdict fields pass through
  assert.equal(r.token, undefined);      // the raw token is only inside the two URLs
});

test('link: two runs give different tokens', async () => {
  const [a] = await run(true); const [b] = await run(true);
  assert.notEqual(a.token_hash, b.token_hash);
});

test('link: ineligible → empty fields, no token made', async () => {
  const [r] = await run(false);
  assert.deepEqual([r.token_hash, r.expires_at, r.approve_url, r.reject_url], ['', '', '', '']);
  assert.equal(r.eligibility_status, 'ineligible');
});

test('link: missing settings fall back to 7 days and localhost:5679', async () => {
  const [r] = await runCodeNode(FILE, { input: [verdict(true)], now: NOW, nodes: { 'Get order': { json: { returns_settings: null } } } });
  assert.equal(r.expires_at, '2026-12-17T06:00:00.000Z');
  assert.ok(r.approve_url.startsWith('http://localhost:5679/webhook/refund-decision?token='));
});
