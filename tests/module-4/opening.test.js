'use strict';
// Tests for code-nodes/module-4b-recovery-check/05-check-opening.js and 06-build-email.js.
// Input items = the claimed cart (from "Claim reminder") merged by position with the AI answer:
//   { ...cart, output: { opening } }   the AI answered
//   { ...cart, error: '...' }          the AI failed (On Error = Continue)
//   { ...cart }                        AI turned off (the AI step was skipped)
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const CHECK = 'code-nodes/module-4b-recovery-check/05-check-opening.js';
const BUILD = 'code-nodes/module-4b-recovery-check/06-build-email.js';
const cart = (over = {}) => ({ claimed: true, message_row_id: 41, cart_row_id: 12, checkout_id: 3300009201, attempt_number: 1,
  email: 'neha.kapoor@example.com', first_name: 'Neha',
  line_items: [{ title: 'Fitness Smartwatch', quantity: 1, price: 7499 }], cart_value: 7499, currency: 'INR',
  recovery_url: 'https://mock-store.local/checkouts/recover/t1', previous_opening: null, is_simulated: true, ...over });
const GOOD = 'Hi Neha, your Fitness Smartwatch is still waiting in your cart whenever you feel ready to pick it up again.';
const check = async (items, env = { AI_PROVIDER: 'groq' }) => runCodeNode(CHECK, { input: items, env });
const one = async (item, env) => (await check([item], env))[0];

test('check-opening: a clean AI opening is kept, writer ai', async () => {
  const out = await one({ ...cart(), output: { opening: `  ${GOOD} ` } });
  assert.equal(out.opening, GOOD);
  assert.equal(out.writer, 'ai');
  assert.equal(out.ai, 'ok');
  assert.deepEqual(out.problems, []);
  assert.equal(out.message_row_id, 41, 'cart fields are passed on');
  assert.equal('output' in out, false, 'the raw AI answer is not passed on');
});

test('check-opening: digits, URLs, emails and discount or pushy words fall back to the template', async () => {
  const cases = [
    ['Your watch is just ₹7499 away!', 'digit'],
    ['Come back at www.example.com to finish your order soon.', 'link'],
    ['Visit https://evil.example to finish.', 'link'],
    ['Write to help@shop.example if you need anything.', 'email'],
    ['Use your coupon before it is gone.', 'coupon'],
    ['Hurry, your cart will not wait forever.', 'hurry'],
    ['This is your last chance to grab it.', 'last chance'],
    ['Only a few left in stock, so come back.', 'only … left'],
    ['Get fifty % off when you come back.', '%'],
    ["Don't miss out on your smartwatch.", "don't miss"],
    ['Big sale today on your watch.', 'sale'],
  ];
  for (const [opening, problem] of cases) {
    const out = await one({ ...cart(), output: { opening } });
    assert.equal(out.writer, 'template', opening);
    assert.equal(out.ai, 'rejected', opening);
    assert.ok(out.problems.some((p) => p.includes(problem)), `${opening} -> ${out.problems.join(', ')}`);
    assert.match(out.opening, /^Hi Neha, it looks like you left a few things in your cart\./);
  }
});

test('check-opening: "feel free to come back" and "salesman" are kept', async () => {
  for (const opening of ['Hi Neha, feel free to come back to your cart whenever you like.', 'Our salesman Ravi saved your cart for you.']) {
    const out = await one({ ...cart(), output: { opening } });
    assert.equal(out.writer, 'ai', `${opening} -> ${out.problems.join(', ')}`);
  }
});

test('check-opening: AI error uses the template, ai failed; AI off uses the template, ai off', async () => {
  const failed = await one({ ...cart(), error: 'Request failed with status code 429' });
  assert.equal(failed.writer, 'template');
  assert.equal(failed.ai, 'failed');
  const off = await one(cart(), { AI_PROVIDER: 'none' });
  assert.equal(off.writer, 'template');
  assert.equal(off.ai, 'off');
});

test('check-opening: empty, missing or 401-character openings use the template', async () => {
  for (const output of [{ opening: '   ' }, {}, { opening: 'a'.repeat(401) }, 'not an object']) {
    const out = await one({ ...cart(), output });
    assert.equal(out.writer, 'template', JSON.stringify(output).slice(0, 40));
    assert.equal(out.ai, 'rejected');
  }
});

test('check-opening: reminder 2 template, and "there" when there is no first name', async () => {
  const out = await one({ ...cart({ attempt_number: 2, first_name: null }), error: 'timeout' });
  assert.equal(out.opening, "Hi there, just a gentle reminder that your cart is still saved. No rush, it's there if you'd like to come back to it.");
});

test('check-opening: several carts keep their own order and answers', async () => {
  const outs = await check([{ ...cart(), output: { opening: GOOD } }, { ...cart({ message_row_id: 42, first_name: 'Rohan' }), error: 'x' }]);
  assert.deepEqual(outs.map((o) => [o.message_row_id, o.writer]), [[41, 'ai'], [42, 'template']]);
});

// ---------------------------------------------------------------- build email
const build = async (item) => (await runCodeNode(BUILD, { input: [item] }))[0];
const checked = (over = {}) => ({ ...cart(), opening: GOOD, writer: 'ai', ai: 'ok', problems: [], ...over });

test('build-email: reminder 1 subject, items, total, link and signature', async () => {
  const out = await build(checked());
  assert.equal(out.to, 'neha.kapoor@example.com');
  assert.equal(out.subject, 'You left something in your cart');
  assert.equal(out.text, [GOOD, '', 'Your cart:', '- Fitness Smartwatch × 1: ₹7,499', 'Total: ₹7,499', '',
    'Return to your cart: https://mock-store.local/checkouts/recover/t1', '', 'Stride & Sound support'].join('\n'));
  assert.equal(out.message_row_id, 41, 'fields are passed on for "Record result"');
});

test('build-email: reminder 2 subject; 2 x 449 is a ₹898 line; paise shown when not whole', async () => {
  const out = await build(checked({ attempt_number: 2, cart_value: 1347.5,
    line_items: [{ title: 'Running Socks (3-pack)', quantity: 2, price: 449 }, { title: 'Laces', quantity: 1, price: 449.5 }] }));
  assert.equal(out.subject, 'Your cart is still waiting');
  assert.match(out.text, /- Running Socks \(3-pack\) × 2: ₹898\n- Laces × 1: ₹449\.50\nTotal: ₹1,347\.50/);
});

test('build-email: titles appear as plain text, never in the opening', async () => {
  const out = await build(checked({ line_items: [{ title: '<b>50% off</b> Watch', quantity: 1, price: 100 }], cart_value: 100 }));
  assert.ok(out.text.includes('- <b>50% off</b> Watch × 1: ₹100'));
  assert.ok(out.text.startsWith(GOOD));
});

test('build-email: no recovery_url means no link line', async () => {
  const out = await build(checked({ recovery_url: null }));
  assert.ok(!out.text.includes('Return to your cart'));
});
