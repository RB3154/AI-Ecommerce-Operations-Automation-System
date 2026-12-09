'use strict';
// Tests for code-nodes/module-5-product-recommendations/10-check-picks.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');
const { P, SETTINGS } = require('./fixtures');

const FILE = 'code-nodes/module-5-product-recommendations/10-check-picks.js';
const withRefs = (ps) => ps.map((p, i) => ({ ...p, ref: 'ABCDE'[i], score: 0.9 - i / 10 }));
const TOP = withRefs([P.lite, P.trail, P.sneakers, P.max]);   // B (trail) and D (max) are over budget
const ai = (picks, intro = 'These suit road running well.') => ({ output: { intro, picks } });
const good = [
  { ref: 'A', reason: 'Light and built for the road, a great everyday trainer.' },
  { ref: 'C', reason: 'Comfortable casual pair for easy days.' },
];
const run = async (input, { top = TOP, message = 'road running shoes under 2500', env = { AI_PROVIDER: 'groq' }, owned = [] } = {}) =>
  (await runCodeNode(FILE, {
    input: [input],
    env,
    nodes: {
      'Pick top 5': { json: { top, ranking: 'ok' } },
      'Find matching products': { json: { settings: SETTINGS } },
      'Validate request': { json: { req: { message } } },
      'Get customer context': { json: { owned } },
    },
  }))[0];
const titles = (out) => out.picks.map((p) => p.candidate.title);

test('check: valid picks pass unchanged, result answered', async () => {
  const out = await run(ai(good));
  assert.equal(out.result, 'answered');
  assert.deepEqual(titles(out), ['Stride Lite Running Shoes', 'Everyday Sneakers']);
  assert.deepEqual(out.picks.map((p) => [p.reason, p.reason_source]), good.map((g) => [g.reason, 'ai']));
  assert.equal(out.intro, 'These suit road running well.');
  assert.equal(out.intro_source, 'ai');
  assert.deepEqual(out.problems, []);
  assert.equal(out.picks[0].candidate.price, 2499);          // the SQL facts travel with the pick
});

test('check: unknown ref dropped (the AI recommends a product it was never given)', async () => {
  const out = await run(ai([{ ref: 'Z', reason: 'The best smartwatch.' }, ...good]));
  assert.deepEqual(titles(out), ['Stride Lite Running Shoes', 'Everyday Sneakers']);
  assert.deepEqual(out.problems, ['unknown ref: Z']);
});

test('check: refs are matched without caring about case or spaces', async () => {
  assert.deepEqual(titles(await run(ai([{ ref: ' a ', reason: good[0].reason }]))), ['Stride Lite Running Shoes']);
});

test('check: duplicate ref dropped', async () => {
  const out = await run(ai([good[0], { ref: 'A', reason: 'Again the same pair.' }]));
  assert.deepEqual(titles(out), ['Stride Lite Running Shoes']);
  assert.deepEqual(out.problems, ['duplicate ref: A']);
});

test('check: second over-budget pick dropped, the better-ranked one kept', async () => {
  const out = await run(ai([{ ref: 'D', reason: 'Very soft for long runs.' }, { ref: 'B', reason: 'Grips well on trails.' }, good[0]]));
  // D (ranked 4th) and B (ranked 2nd) are both over budget: B stays, the AI's order is kept
  assert.deepEqual(titles(out), ['Trail Running Shoes', 'Stride Lite Running Shoes']);
  assert.deepEqual(out.problems, ['too many over-budget picks: D']);
});

test('check: more than 3 picks → the first 3', async () => {
  const top = withRefs([P.socks, P.bands, P.mat, P.sneakers, P.lite]);
  const picks = ['A', 'B', 'C', 'D'].map((ref) => ({ ref, reason: 'A solid choice for this.' }));
  const out = await run(ai(picks), { top });
  assert.equal(out.picks.length, 3);
  assert.deepEqual(out.problems, ['more than 3 picks']);
});

test('check: a reason with a price is replaced by a code reason', async () => {
  const out = await run(ai([{ ref: 'A', reason: 'Only ₹2,499 and light.' }, good[1]]));
  assert.equal(out.picks[0].reason, 'A good match for footwear: running, shoes, lightweight.');
  assert.equal(out.picks[0].reason_source, 'code');
  assert.deepEqual(out.problems, ['reason A replaced: contains a number']);
  assert.equal(out.result, 'answered');
});

test('check: a reason with a link, markup, a promise or Hindi script is replaced', async () => {
  const bad = [
    ['See https://example.com for more.', 'contains a link or markup'],
    ['**Great** pair for runs.', 'contains a link or markup'],
    ['Comes with free delivery and a discount.', 'makes a promise'],
    ['We will notify you when it is back.', 'makes a promise'],
    ['रोड रनिंग के लिए अच्छा जूता।', 'wrong script'],
  ];
  for (const [reason, why] of bad) {
    const out = await run(ai([{ ref: 'A', reason }]));
    assert.equal(out.picks[0].reason_source, 'code', reason);
    assert.deepEqual(out.problems, [`reason A replaced: ${why}`], reason);
  }
});

test('check: Hindi script is fine when the customer wrote in Hindi', async () => {
  const out = await run(ai([{ ref: 'A', reason: 'रोड रनिंग के लिए अच्छा जूता।' }]), { message: 'रोड के लिए जूते' });
  assert.equal(out.picks[0].reason_source, 'ai');
});

test('check: an empty or too long reason is replaced', async () => {
  for (const reason of ['', '   ', 'x'.repeat(201)]) {
    assert.equal((await run(ai([{ ref: 'A', reason }]))).picks[0].reason_source, 'code');
  }
});

test('check: a reason naming a product the customer already owns is replaced', async () => {
  const out = await run(ai([{ ref: 'C', reason: 'Pairs well with your Stride Max Cushion Running Shoes.' }]),
    { owned: [{ product_id: 6, title: 'Stride Max Cushion Running Shoes', category: 'Footwear' }] });
  assert.equal(out.picks[0].reason_source, 'code');
  assert.deepEqual(out.problems, ['reason C replaced: names a past purchase']);
});

test('check: a bad intro is replaced by the plain one', async () => {
  const out = await run(ai(good, 'Top 3 picks, 20% off today!'));
  assert.equal(out.intro, 'Here are our best matches for you.');
  assert.equal(out.intro_source, 'code');
  assert.deepEqual(out.problems, ['intro replaced: contains a number']);
});

test('check: all picks invalid → fallback with 3 products (at most 1 over budget) and code reasons', async () => {
  const top = withRefs([P.lite, P.trail, P.sneakers, P.max]);
  const out = await run(ai([{ ref: 'Q', reason: 'x' }, { ref: 'R', reason: 'y' }]), { top });
  assert.equal(out.result, 'fallback');
  assert.deepEqual(titles(out), ['Stride Lite Running Shoes', 'Trail Running Shoes', 'Everyday Sneakers']);
  assert.ok(out.picks.every((p) => p.reason_source === 'code'));
  assert.equal(out.intro_source, 'code');
});

test('check: fallback takes within-budget products first when 3 fit', async () => {
  const top = withRefs([P.trail, P.socks, P.bands, P.mat]);
  const out = await run({ error: 'Groq 503' }, { top });
  assert.deepEqual(titles(out), ['Running Socks (3-pack)', 'Resistance Bands Set', 'Yoga Mat (6mm)']);
});

test('check: AI error → fallback', async () => {
  const out = await run({ error: { message: 'Request failed with status code 429' } });
  assert.equal(out.result, 'fallback');
  assert.deepEqual(out.problems, ['ai_failed']);
});

test('check: AI off → fallback', async () => {
  const out = await run({ top: [] }, { env: { AI_PROVIDER: 'none' } });
  assert.equal(out.result, 'fallback');
  assert.deepEqual(out.problems, ['ai_off']);
});

test('check: picks that are not a list → fallback', async () => {
  assert.equal((await run(ai('A, C'))).result, 'fallback');
});
