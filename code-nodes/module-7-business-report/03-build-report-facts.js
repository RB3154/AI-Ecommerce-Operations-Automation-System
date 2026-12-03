// Module 7 · Business Report, Stage 2
// n8n node: "Build report facts" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Runs on the Success output of "Get business metrics".
//
// Compares this period with the previous one and prepares:
//   changes           for each metric: now, before, diff, pct (1 decimal) and direction up | down | same | new
//                     ("new" = there was nothing before, so a percentage would be meaningless)
//   ai_facts          plain sentences for the AI (it may READ numbers, but must not WRITE any)
//   attention_titles  product names, so the AI check can ignore digits that are part of a name ("Water Bottle 1L")
// All counts come from the SQL query; this node only subtracts and compares them.

const row = $input.first().json;
const m = typeof row.metrics === 'string' ? JSON.parse(row.metrics) : row.metrics;
const period = $('Set report period').first().json;
const unit = period.report_type === 'weekly' ? 'week' : 'day';

const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
function change(now, before) {
  if (now === null || now === undefined || before === null || before === undefined) {
    const same = (now ?? null) === (before ?? null);
    return { now: now ?? null, before: before ?? null, diff: null, pct: null,
      direction: same ? 'same' : (before === null || before === undefined ? 'new' : 'down') };
  }
  const diff = round(now - before, 2);
  if (now === before) return { now, before, diff: 0, pct: null, direction: 'same' };
  if (before === 0) return { now, before, diff, pct: null, direction: 'new' };
  return { now, before, diff, pct: round(((now - before) / before) * 100, 1), direction: now > before ? 'up' : 'down' };
}

const KEYS = ['orders', 'completed', 'pending', 'sales', 'aov', 'returns', 'refund_amount', 'carts', 'support', 'escalated'];
const changes = Object.fromEntries(KEYS.map((k) => [k, change(m.current[k], m.previous[k])]));

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const MONEY = new Set(['sales', 'aov', 'refund_amount']);
const show = (k, v) => (v === null || v === undefined ? 'not available' : MONEY.has(k) ? inr.format(v) : String(v));
const compare = (k) => {
  const c = changes[k];
  if (c.direction === 'up') return `higher than the previous ${unit} (${show(k, c.before)})`;
  if (c.direction === 'down') return `lower than the previous ${unit} (${show(k, c.before)})`;
  if (c.direction === 'same') return `the same as the previous ${unit}`;
  return `there were none in the previous ${unit}`;
};
const line = (label, k) => `${label}: ${show(k, changes[k].now)}, ${compare(k)}.`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list = (a, f) => (a.length ? a.map(f).join('; ') : 'none');

const cur = m.current;
const inv = m.inventory;
const dq = m.data_quality;
const incomplete = [
  dq.orders_without_customer ? plural(dq.orders_without_customer, 'order without a customer', 'orders without a customer') : '',
  dq.refunds_without_amount ? plural(dq.refunds_without_amount, 'refund without an amount', 'refunds without an amount') : '',
].filter(Boolean);

const aiFacts = [
  cur.orders === 0 ? `Orders: there were no orders this ${unit}, ${compare('orders')}.` : line('Orders', 'orders'),
  line('Sales', 'sales'),
  cur.aov === null ? 'Average order value: not available because there were no orders to average.' : line('Average order value', 'aov'),
  line('Completed orders', 'completed'),
  line('Orders still waiting to be shipped', 'pending'),
  `Cancelled orders (voided or refunded): ${cur.cancelled}.`,
  line('Return requests', 'returns'),
  line('Refunds', 'refund_amount'),
  line('Abandoned checkouts', 'carts'),
  `Recoverable abandoned checkouts: ${cur.carts_recoverable}.`,
  line('Support questions', 'support'),
  `Support questions escalated to a person: ${cur.escalated}.`,
  `Out of stock: ${list(inv.out_of_stock, (p) => p.title)}.`,
  `Low stock: ${list(inv.low_stock, (p) => `${p.title} (${p.qty} left, threshold ${p.threshold})`)}.`,
  `Incomplete records: ${incomplete.length ? incomplete.join(', ') : 'none'}.`,
].join('\n');

const attentionTitles = [...new Set([...inv.out_of_stock, ...inv.low_stock].map((p) => p.title))];

return [{
  json: {
    period,
    metrics: m,
    changes,
    attention_titles: attentionTitles,
    ai_facts: aiFacts,
    is_simulated: ($env.APP_MODE || 'mock') !== 'live',
  },
}];
