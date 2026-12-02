// Module 6b · Daily Inventory Report, Stage 1
// n8n node: "Build report facts" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs on the Success output of "Get inventory snapshot".
//
// Tidies the SQL result and prepares two things:
//   - the facts for the AI, as plain sentences (the AI may READ numbers, but must not WRITE any)
//   - the list of product titles, so the AI check can ignore digits that are part of a name ("Water Bottle 1L")
// No numbers are calculated here: they all come from the query.

const row = $input.first().json;
const r = typeof row.report === 'string' ? JSON.parse(row.report) : row.report;
const t = r.totals;
const TZ = 'Asia/Kolkata';
const when = (d) => new Intl.DateTimeFormat('en-IN', {
  timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(d));
const words = (s) => String(s).replace(/_/g, ' ');
const list = (a, f) => (a.length ? a.map(f).join('; ') : 'none');

const aiFacts = [
  `Products tracked: ${t.products}. In stock: ${t.in_stock}. Low stock: ${t.low_stock}. Out of stock: ${t.out_of_stock}.`,
  `Out of stock: ${list(r.out_of_stock, (p) => `${p.title} (sold ${p.sold_7d} in the last 7 days)`)}`,
  `Low stock, most urgent first: ${list(r.low_stock, (p) => `${p.title} (${p.qty} left, threshold ${p.threshold}, sold ${p.sold_7d} in the last 7 days)`)}`,
  `In stock but could run out within two weeks at the current sales pace: ${list(r.watch, (p) => `${p.title} (about ${p.days_of_cover} days left)`)}`,
  `Stock changes since yesterday: ${list(r.changes, (c) => `${c.title} went from ${c.qty_before} to ${c.qty_after}, now ${words(c.status)}`)}`,
].join('\n');

const titles = [...new Set([...r.out_of_stock, ...r.low_stock, ...r.watch, ...r.changes].map((p) => p.title))];

return [{
  json: {
    report: r,
    period_label: `${when(r.period_start)} to ${when(r.period_end)}`,
    report_date: new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(r.period_end)),
    attention_count: r.out_of_stock.length + r.low_stock.length + r.watch.length,
    is_simulated: ($env.APP_MODE || 'mock') !== 'live',
    titles,
    ai_facts: aiFacts,
  },
}];
