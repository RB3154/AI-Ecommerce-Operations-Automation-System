// Module 5 · Product Recommendations
// n8n node: "Build reply" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Writes the answer the customer gets. The words come from "Check picks" (checked AI reasons, or code reasons);
// every fact comes from the database rows those picks carry: title, price, currency, stock, link.
// - availability: "Only N left" at or under the product's low-stock threshold, otherwise "In stock"
// - an over-budget pick (near-miss rule) is labelled with the difference worked out here: "₹99 over your budget"
// - if every pick is over budget, the message says so first: "Nothing fits your budget of ₹X exactly, ..."
// - out-of-stock products that would have fitted are mentioned in a note
// Output: { body: { status, message, recommendations, out_of_stock_note, simulated: true }, ranking, problems }
// (body.status = 'answered' or 'fallback'; a degraded ranking only adds 'ranking_degraded' to problems.)

const check = $('Check picks').first().json;
const found = $('Find matching products').first().json;
const budget = Number($('Clean preferences').first().json.prefs?.budget_max) || null;
const ranking = $('Pick top 5').first().json.ranking;

const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const list = (xs) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

const recommendations = check.picks.map(({ candidate: c, reason }) => {
  const over = budget && c.over_budget && Number(c.price) > budget ? Math.round((Number(c.price) - budget) * 100) / 100 : null;
  return {
    title: c.title,
    category: c.category,
    price: Number(c.price),
    currency: c.currency,
    availability: Number(c.stock) <= Number(c.low_stock_threshold) ? `Only ${c.stock} left` : 'In stock',
    url: c.url,
    reason,
    over_budget_by: over,
  };
});

const lines = recommendations.map((r) =>
  `- ${r.title}, ${rupees(r.price)}${r.over_budget_by ? `, ${rupees(r.over_budget_by)} over your budget` : ''} (${r.availability}): ${r.reason}`);
const allOver = budget && recommendations.length > 0 && recommendations.every((r) => r.over_budget_by);
const opening = allOver ? `Nothing fits your budget of ${rupees(budget)} exactly, but this is close:` : check.intro;

const oos = Array.isArray(found.out_of_stock_matches) ? found.out_of_stock_matches : [];
const out_of_stock_note = oos.length ? `${list(oos)} would fit but ${oos.length === 1 ? 'is' : 'are'} out of stock right now.` : null;

const message = [opening, ...lines, ...(out_of_stock_note ? [out_of_stock_note] : [])].join('\n');
const problems = [...(check.problems || []), ...(ranking === 'degraded' ? ['ranking_degraded'] : [])];

return [{ json: {
  body: { status: check.result, message, recommendations, out_of_stock_note, simulated: true },
  ranking,
  problems,
} }];
