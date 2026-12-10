'use strict';
// Tests for code-nodes/module-4b-recovery-check/08-cart-result.js and endings/{run-done,db-failure}.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const DIR = 'code-nodes/module-4b-recovery-check/';
const built = (over = {}) => ({ claimed: true, message_row_id: 41, cart_row_id: 12, checkout_id: 3300009201, attempt_number: 1,
  email: 'neha.kapoor@example.com', first_name: 'Neha', opening: 'Hi Neha, your cart is saved.', writer: 'ai', ai: 'ok', problems: [],
  to: 'neha.kapoor@example.com', subject: 'You left something in your cart', text: 'Hi Neha ...', is_simulated: true, ...over });

// ---------------------------------------------------------------- cart result
const cartResult = async ({ record = { message_status: 'sent', recovery_status: 'contacted', recovery_attempts: 1 },
  sent = { accepted: ['neha.kapoor@example.com'] }, b = built() } = {}) => (await runCodeNode(DIR + '08-cart-result.js', {
  input: [record], nodes: { 'Build email': { json: b }, 'Send email': { json: sent } } }))[0];

test('cart-result: sent and recorded', async () => {
  assert.deepEqual(await cartResult(), { claimed: true, cart_row_id: 12, attempt_number: 1, writer: 'ai', ai: 'ok', problems: [],
    email_ok: true, email_error: null, record_ok: true, record_error: null, recovery_status: 'contacted' });
});

test('cart-result: email failed after its tries is email_ok false with the error', async () => {
  const r = await cartResult({ sent: { error: 'connect ECONNREFUSED 172.18.0.5:1025' },
    record: { message_status: 'failed', recovery_status: 'pending', recovery_attempts: 1 } });
  assert.equal(r.email_ok, false);
  assert.equal(r.email_error, 'connect ECONNREFUSED 172.18.0.5:1025');
  assert.equal(r.record_ok, true);
});

test('cart-result: record error or no row is record_ok false', async () => {
  const a = await cartResult({ record: { error: 'connection terminated' } });
  assert.equal(a.record_ok, false);
  assert.equal(a.record_error, 'connection terminated');
  const b = await cartResult({ record: {} });
  assert.equal(b.record_ok, false);
  assert.equal(b.record_error, 'nothing recorded (message no longer sending)');
});

// ---------------------------------------------------------------- run done
const CLOSED = { recovered: 1, exhausted: 2, cancelled_no_consent: 1, cancelled_no_email: 0 };
const ok = (over = {}) => ({ claimed: true, cart_row_id: 12, attempt_number: 1, writer: 'ai', ai: 'ok', problems: [],
  email_ok: true, email_error: null, record_ok: true, record_error: null, recovery_status: 'contacted', ...over });
const runDone = async (items, { due = items.length, env = { APP_MODE: 'mock', AI_PROVIDER: 'groq' } } = {}) => (await runCodeNode(DIR + 'endings/run-done.js', {
  executionId: '950', env, input: items,
  nodes: { 'Close finished carts': { json: CLOSED },
    'Find due carts': { all: due === 0 ? [{}] : Array.from({ length: due }, (_, i) => ({ cart_row_id: i + 1 })) } } }))[0];

function common(row) {
  assert.equal(row.workflow_name, 'cart-recovery');
  assert.equal(row.event_type, 'abandoned_cart/check');
  assert.equal(row.execution_reference, '950');
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
  assert.equal(row.status_code, null);
  assert.ok(!JSON.stringify(row).includes('@'), 'no email addresses anywhere');
}

test('endings-4b: nothing due is success with the close counts', async () => {
  const row = await runDone([{}], { due: 0 });
  common(row);
  assert.equal(row.outcome, 'success');
  assert.equal(row.error_message, null);
  assert.deepEqual(row.details, { closed: CLOSED, due: 0, claimed: 0, not_claimed: 0, sent: 0, failed: 0, template_used: 0,
    ai_failed: 0, ai_rejected: 0, problems: [], is_simulated: true });
});

test('endings-4b: two sent is success', async () => {
  const row = await runDone([ok(), ok({ cart_row_id: 13, attempt_number: 2 })]);
  assert.equal(row.outcome, 'success');
  assert.equal(row.details.sent, 2);
  assert.equal(row.details.claimed, 2);
});

test('endings-4b: one email failed is partial', async () => {
  const row = await runDone([ok(), ok({ cart_row_id: 13, email_ok: false, email_error: 'SMTP down' })]);
  common(row);
  assert.equal(row.outcome, 'partial');
  assert.equal(row.details.failed, 1);
  assert.equal(row.error_message, '1 reminder email(s) failed after 3 tries: SMTP down');
});

test('endings-4b: AI rejected is partial, template_used 1', async () => {
  const row = await runDone([ok({ writer: 'template', ai: 'rejected', problems: ['digit'] })]);
  assert.equal(row.outcome, 'partial');
  assert.equal(row.details.template_used, 1);
  assert.equal(row.details.ai_rejected, 1);
  assert.equal(row.error_message, 'The template replaced 1 AI opening(s) (0 AI failure(s), 1 rejected)');
});

test('endings-4b: AI off is success with the template', async () => {
  const row = await runDone([ok({ writer: 'template', ai: 'off' })], { env: { APP_MODE: 'mock', AI_PROVIDER: 'none' } });
  assert.equal(row.outcome, 'success');
  assert.equal(row.details.template_used, 1);
});

test('endings-4b: a cart another run already claimed is counted, still success', async () => {
  const row = await runDone([ok(), { claimed: false, cart_row_id: 13 }]);
  assert.equal(row.outcome, 'success');
  assert.equal(row.details.not_claimed, 1);
});

test('endings-4b: record failed or claim failed is error', async () => {
  const a = await runDone([ok({ record_ok: false, record_error: 'connection terminated' })]);
  assert.equal(a.outcome, 'error');
  assert.match(a.error_message, /^Saving 1 reminder result\(s\) failed: connection terminated/);
  const b = await runDone([{ error: 'duplicate key value' }]);
  assert.equal(b.outcome, 'error');
  assert.match(b.error_message, /^Claiming 1 reminder\(s\) failed: duplicate key value/);
});

test('endings-4b: db failure is error with the reason', async () => {
  const [row] = await runCodeNode(DIR + 'endings/db-failure.js', { executionId: '950', env: { APP_MODE: 'mock' },
    input: [{ message: 'relation "abandoned_carts" does not exist' }] });
  common(row);
  assert.equal(row.outcome, 'error');
  assert.equal(row.error_message, 'Cart recovery database step failed: relation "abandoned_carts" does not exist');
});

// Security fix L1: an SMTP error often contains the recipient's address; it is masked before it reaches the log.
test('endings-4b (L1): an email address inside an email error is masked in error_message', async () => {
  const row = await runDone([ok({ email_ok: false, email_error: '550 5.1.1 <neha.kapoor@example.com>: user unknown' })]);
  assert.equal(row.error_message, '1 reminder email(s) failed after 3 tries: 550 5.1.1 <n***@example.com>: user unknown');
  assert.ok(!row.error_message.includes('neha.kapoor'));
});
