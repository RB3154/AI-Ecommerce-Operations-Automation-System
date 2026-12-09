// Module 5 · Product Recommendations
// n8n node: "Build no-match reply" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Runs when "Any matches?" says no: the request was for something the store doesn't sell, or no product
// passed the rules. Builds a clear answer from database facts only (prices from "Find matching products",
// the budget the customer gave). No AI is involved, so nothing here can be made up.
// Output: the reply body { status: 'no_match', message, recommendations: [], out_of_stock_note, simulated: true }

const prefs = $('Clean preferences').first().json.prefs;
const found = $('Find matching products').first().json;
const categories = $('Get customer context').first().json.catalog_categories || [];

const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const list = (xs) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

let message;
if (prefs.unsupported) {
  // prefs.wanted is AI-written text, so it is never put in the reply (security review F1, 2026-12-09):
  // it could carry markup or a made-up promise. The categories come from the database.
  message = `We don't sell that. We sell ${list(categories)}.`;
} else if (prefs.budget_max && found.cheapest) {
  message = `We don't have ${prefs.category || 'anything'} under ${rupees(prefs.budget_max)} right now. `
    + `Our most affordable ${prefs.category || 'product'} is ${found.cheapest.title} at ${rupees(found.cheapest.price)}.`;
} else {
  message = `Right now we have nothing new to recommend${prefs.category ? ` in ${prefs.category}` : ''}.`;
}

const oos = Array.isArray(found.out_of_stock_matches) ? found.out_of_stock_matches : [];
const out_of_stock_note = !prefs.unsupported && oos.length
  ? `${list(oos)} would fit but ${oos.length === 1 ? 'is' : 'are'} out of stock right now.`
  : null;
if (out_of_stock_note) message += ' ' + out_of_stock_note;

return [{ json: { status: 'no_match', message, recommendations: [], out_of_stock_note, simulated: true } }];
