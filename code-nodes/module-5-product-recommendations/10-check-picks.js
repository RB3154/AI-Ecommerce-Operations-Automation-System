// Module 5 · Product Recommendations
// n8n node: "Check picks" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Guardrail 2, the check AFTER the AI. "Compare products" only suggested picks; this code decides what the
// customer sees:
// - a pick must name one of the refs (A..E) the AI was given: anything else is dropped (a made-up product)
// - no product twice; at most max_over_budget_picks over-budget picks (the best-ranked one stays); at most 3
// - a reason (or the intro) is replaced by a plain one written by code if it is empty or too long, has a link
//   or markup, has a number (prices and stock are added by code later, from the database), promises
//   something (discount, refund, free, notify...), uses Hindi script the customer didn't use, or names a
//   product the customer already bought (the reply never reveals past purchases)
// - no valid pick left, AI failed, or AI turned off → fallback: the best-ranked products (within budget
//   first, at most max_over_budget_picks over budget) with code-written reasons
// Input: { output: { intro, picks: [{ ref, reason }] } } from the chain, or an { error } item, or the item from
//        the false branch of "AI turned on? (compare)".
// Output: { result: 'answered'|'fallback', intro, intro_source, picks: [{ candidate, reason, reason_source }], problems }

const MAX_PICKS = 3;
const MAX_TEXT = 200;
const PLAIN_INTRO = 'Here are our best matches for you.';

const top = $('Pick top 5').first().json.top || [];
const maxOver = Number($('Find matching products').first().json.settings?.max_over_budget_picks ?? 1);
const message = String($('Validate request').first().json.req?.message || '');
const owned = ($('Get customer context').first().json.owned || []).map((o) => String(o.title || '').toLowerCase()).filter(Boolean);
const problems = [];

const DEVANAGARI = /[ऀ-ॿ]/;
const MARKUP = /https?:\/\/|www\.|<\/?[a-z][^>]*>|\]\(|\*\*|__|`|^\s*#{1,6}\s|^\s*[-*]\s/im;
const PROMISE = /\b(discount\w*|refund\w*|free|coupons?|vouchers?|cashback|offer(s|ed)? you|guarantee\w*|notif\w*|let you know|remind\w*)\b/i;

// Why a text may not be shown, or null if it is fine.
const fault = (t) => {
  if (typeof t !== 'string' || !t.trim() || t.length > MAX_TEXT) return 'empty or too long';
  if (MARKUP.test(t)) return 'contains a link or markup';
  if (/\d/.test(t)) return 'contains a number';
  if (PROMISE.test(t)) return 'makes a promise';
  if (DEVANAGARI.test(t) && !DEVANAGARI.test(message)) return 'wrong script';
  if (owned.some((title) => t.toLowerCase().includes(title))) return 'names a past purchase';
  return null;
};
const codeReason = (c) => {
  const tags = (Array.isArray(c.tags) ? c.tags : []).slice(0, 3).map((x) => String(x).replace(/-/g, ' ').replace(/\d/g, '').trim()).filter(Boolean);
  const what = String(c.category || 'you').toLowerCase();
  return tags.length ? `A good match for ${what}: ${tags.join(', ')}.` : `A good match for ${what}.`;
};
const rank = (c) => top.indexOf(c);

const fallback = (why) => {
  if (why) problems.push(why);
  const within = top.filter((c) => !c.over_budget).slice(0, MAX_PICKS);
  const over = top.filter((c) => c.over_budget).slice(0, Math.max(0, Math.min(maxOver, MAX_PICKS - within.length)));
  const chosen = [...within, ...over].sort((a, b) => rank(a) - rank(b));
  return [{ json: {
    result: 'fallback', intro: PLAIN_INTRO, intro_source: 'code',
    picks: chosen.map((c) => ({ candidate: c, reason: codeReason(c), reason_source: 'code' })),
    problems,
  } }];
};

if (String($env.AI_PROVIDER || '').toLowerCase() !== 'groq') return fallback('ai_off');
const raw = $input.first().json.output;
if (!raw || typeof raw !== 'object') return fallback('ai_failed');
if (!Array.isArray(raw.picks)) return fallback('picks missing');

// 1. Only refs the AI was given, each once.
const byRef = new Map(top.map((c) => [String(c.ref).toUpperCase(), c]));
const seen = new Set();
let picks = [];
for (const p of raw.picks) {
  const ref = String(p?.ref ?? '').trim().toUpperCase();
  if (!byRef.has(ref)) { problems.push(`unknown ref: ${ref || '(empty)'}`); continue; }
  if (seen.has(ref)) { problems.push(`duplicate ref: ${ref}`); continue; }
  seen.add(ref);
  picks.push({ ref, candidate: byRef.get(ref), reason: p?.reason });
}

// 2. Near-miss rule: at most maxOver over-budget picks, the best-ranked ones stay.
const over = picks.filter((p) => p.candidate.over_budget).sort((a, b) => rank(a.candidate) - rank(b.candidate));
if (over.length > maxOver) {
  const drop = new Set(over.slice(maxOver).map((p) => p.ref));
  problems.push(`too many over-budget picks: ${[...drop].join(', ')}`);
  picks = picks.filter((p) => !drop.has(p.ref));
}

// 3. At most 3.
if (picks.length > MAX_PICKS) { problems.push(`more than ${MAX_PICKS} picks`); picks = picks.slice(0, MAX_PICKS); }

if (picks.length === 0) return fallback('no valid pick');

// 4. Words: replace any reason or intro that may not be shown.
const checked = picks.map((p) => {
  const why = fault(p.reason);
  if (why) problems.push(`reason ${p.ref} replaced: ${why}`);
  return { candidate: p.candidate, reason: why ? codeReason(p.candidate) : p.reason.trim(), reason_source: why ? 'code' : 'ai' };
});
const introFault = fault(raw.intro);
if (introFault) problems.push(`intro replaced: ${introFault}`);

return [{ json: {
  result: 'answered',
  intro: introFault ? PLAIN_INTRO : raw.intro.trim(),
  intro_source: introFault ? 'code' : 'ai',
  picks: checked,
  problems,
} }];
