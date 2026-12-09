// Module 5 · Product Recommendations
// n8n node: "Pick top 5" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Puts the products that passed the rules in order of how well they match the request, and keeps the top 5
// for the AI to compare. Input: the "Rank by meaning" item: Qdrant's answer
// { result: { points: [{ score, payload: { metadata: { product_id } } }] } }, or an error item when Ollama or
// Qdrant was down (both HTTP nodes continue on error).
// - ok: highest score first; a product Qdrant didn't return goes last, in the database order.
//   Near-miss rule: an over-budget product stays only if it is one of the 3 best matches overall.
// - degraded (error or no scores): the database order (within budget first, then price); over-budget
//   products only when fewer than 3 products fit the budget.
// Output: { top: [candidate + { ref: 'A'..'E', score }], ranking: 'ok'|'degraded' }
// The refs are what the AI uses to name a product, so it never has to copy an id.

const TOP = 5;
const STRONG_MATCH = 3;      // an over-budget product must rank in the top 3 to be offered
const REFS = ['A', 'B', 'C', 'D', 'E'];

const candidates = $('Find matching products').first().json.candidates || [];
const res = $input.first().json;
const points = Array.isArray(res?.result?.points) ? res.result.points : (Array.isArray(res?.result) ? res.result : []);

const scores = new Map();
for (const p of points) {
  const id = Number(p?.payload?.metadata?.product_id);
  if (Number.isFinite(id) && Number.isFinite(p.score) && !scores.has(id)) scores.set(id, p.score);
}
const ranking = !res?.error && scores.size > 0 ? 'ok' : 'degraded';

let ordered;
if (ranking === 'ok') {
  ordered = candidates
    .map((c, i) => ({ c, i, score: scores.has(Number(c.shopify_product_id)) ? scores.get(Number(c.shopify_product_id)) : null }))
    .sort((a, b) => (a.score === null) - (b.score === null) || (b.score ?? 0) - (a.score ?? 0) || a.i - b.i)
    .filter((x, pos) => !x.c.over_budget || pos < STRONG_MATCH);
} else {
  const within = candidates.filter((c) => !c.over_budget).length;
  ordered = candidates.map((c, i) => ({ c, i, score: null })).filter((x) => !x.c.over_budget || within < STRONG_MATCH);
}

const top = ordered.slice(0, TOP).map((x, k) => ({ ...x.c, ref: REFS[k], score: x.score }));
return [{ json: { top, ranking } }];
