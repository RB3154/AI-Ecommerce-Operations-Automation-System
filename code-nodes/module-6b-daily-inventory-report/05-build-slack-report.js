// Module 6b · Daily Inventory Report, Stage 3
// n8n node: "Build Slack report" (Code node, Mode: Run Once for All Items)
// Runs after "Check AI summary (or fallback)".
// Every number comes from "Get inventory snapshot" (SQL). The AI summary is shown as words only, and labelled.

const f = $('Build report facts').first().json;
const s = $('Check AI summary (or fallback)').first().json;
const r = f.report;
const t = r.totals;
const sim = f.is_simulated ? '  _(SIMULATED)_' : '';
const more = (a, n, fmt) => a.slice(0, n).map(fmt).join('\n') + (a.length > n ? `\n   …and ${a.length - n} more` : '');
const cover = (d) => (d === null || d === undefined ? 'no sales in 7 days' : `about ${d} days left`);

const lines = [
  `:clipboard: *Daily inventory report*: ${f.report_date}${sim}`,
  `*Stock health:* ${t.products} products · ${t.in_stock} in stock · ${t.low_stock} low · ${t.out_of_stock} out · ${t.units_on_hand} units on hand`,
  '',
  `:rotating_light: *Out of stock (${r.out_of_stock.length})*`,
  r.out_of_stock.length ? more(r.out_of_stock, 10, (p) => `   • ${p.title} (${p.sku})`) : '   none',
  `:warning: *Low stock (${r.low_stock.length})*`,
  r.low_stock.length ? more(r.low_stock, 10, (p) => `   • ${p.title}: ${p.qty} left, threshold ${p.threshold} (${cover(p.days_of_cover)})`) : '   none',
  `:hourglass_flowing_sand: *Could run out within 14 days (${r.watch.length})*`,
  r.watch.length ? more(r.watch, 10, (p) => `   • ${p.title}: ${p.qty} left, ${cover(p.days_of_cover)}`) : '   none',
  `:arrows_counterclockwise: *Changes in the last 24 hours (${r.changes.length})*`,
  r.changes.length ? more(r.changes, 10, (c) => `   • ${c.title}: ${c.qty_before} → ${c.qty_after} (${c.updates} update${c.updates === 1 ? '' : 's'})`) : '   none',
  '',
  `*Summary* ${s.ai_status === 'generated' ? '_(written by AI, words only, checked)_' : '_(standard text)_'}`,
  s.summary,
];

return [{ json: { text: lines.join('\n') } }];
