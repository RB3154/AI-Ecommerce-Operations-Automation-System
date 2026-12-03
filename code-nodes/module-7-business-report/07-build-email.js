// Module 7 · Business Report, Stage 3
// n8n node: "Build email" (Code node, Mode: Run Once for All Items)
// Runs on the true output of "Report is new?" (the input item is the saved report's { id }).
//
// Builds the owner's email (HTML + plain text) and the one-line Slack ping. Every number comes from
// "Build report facts" (SQL); the AI's words are only the summary paragraph. Every value put into the
// HTML goes through esc(), so a product or store name can never break or inject into the email.

const reportId = $input.first().json.id;
const f = $('Build report facts').first().json;
const s = $('Check AI summary (or fallback)').first().json;
const m = f.metrics;
const cur = m.current;
const inv = m.inventory;
const dq = m.data_quality;
const isWeekly = f.period.report_type === 'weekly';
const kind = isWeekly ? 'Weekly' : 'Daily';
const sim = f.is_simulated ? ' (SIMULATED)' : '';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const oneLine = (v) => String(v ?? '').replace(/[\r\n"]+/g, ' ').replace(/\s+/g, ' ').trim();   // safe in a mail header
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const MONEY = new Set(['sales', 'aov', 'refund_amount']);
const val = (k, v) => (v === null || v === undefined ? '–' : MONEY.has(k) ? inr.format(v) : String(v));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const join = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

const ROWS = [
  ['orders', 'Orders'], ['completed', 'Completed orders'], ['pending', 'Waiting to ship'], ['sales', 'Sales'],
  ['aov', 'Average order value'], ['returns', 'Return requests'], ['refund_amount', 'Refunds'],
  ['carts', 'Abandoned checkouts'], ['support', 'Support questions'], ['escalated', 'Escalated to a person'],
];
function changeText(k) {
  const c = f.changes[k];
  if (c.direction === 'same') return 'no change';
  if (c.direction === 'new') return 'new';
  const arrow = c.direction === 'up' ? '▲' : '▼';
  if (c.diff === null) return arrow;
  const sign = c.diff > 0 ? '+' : '-';
  const amount = MONEY.has(k) ? inr.format(Math.abs(c.diff)) : String(Math.abs(c.diff));
  return `${arrow} ${sign}${amount}${c.pct === null ? '' : ` (${c.pct > 0 ? '+' : ''}${c.pct}%)`}`;
}

// ---- Content shared by the HTML and the text version -----------------------------------------
const attention = [];
attention.push(`Out of stock: ${inv.out_of_stock.length ? inv.out_of_stock.map((p) => p.title).join(', ') : 'none'}`);
attention.push(`Low stock: ${inv.low_stock.length ? inv.low_stock.map((p) => `${p.title} (${p.qty} left, threshold ${p.threshold})`).join(', ') : 'none'}`);
attention.push(`Abandoned checkouts that can still be recovered: ${cur.carts_recoverable}`);
attention.push(`Support questions escalated to a person: ${cur.escalated}`);
attention.push(`Cancelled orders (voided or refunded): ${cur.cancelled}`);
const incomplete = [
  dq.orders_without_customer ? plural(dq.orders_without_customer, 'order without a customer', 'orders without a customer') : '',
  dq.refunds_without_amount ? plural(dq.refunds_without_amount, 'refund without an amount', 'refunds without an amount') : '',
].filter(Boolean);
const dqNote = incomplete.length
  ? `Incomplete records: ${join(incomplete)}. They are counted where possible; refunds without an amount are not in the refund total.`
  : '';
const noOrders = cur.orders === 0 ? 'No orders in this period.' : '';
const aiLabel = s.ai_status === 'generated' ? 'written by AI, checked' : 'standard text';
const title = `${kind} operations report: ${f.period.label}`;

// ---- HTML -------------------------------------------------------------------------------------
const td = 'padding:6px 10px;border-bottom:1px solid #e5e7eb;';
const tableRows = ROWS.map(([k, label]) => {
  const c = f.changes[k];
  return `<tr data-metric="${k}"><td style="${td}">${esc(label)}</td><td style="${td}text-align:right">${esc(val(k, c.now))}</td>`
    + `<td style="${td}text-align:right;color:#6b7280">${esc(val(k, c.before))}</td><td style="${td}text-align:right">${esc(changeText(k))}</td></tr>`;
}).join('\n');
const html = `<!DOCTYPE html>
<html><body style="font-family:Arial,Helvetica,sans-serif;color:#111827;max-width:640px;margin:0 auto;padding:16px">
<p style="color:#6b7280;margin:0">${esc(oneLine(m.store.name))}</p>
<h2 style="margin:4px 0 16px">${esc(title)}${f.is_simulated ? ' <span style="color:#b45309">(SIMULATED data)</span>' : ''}</h2>
<h3 style="margin:16px 0 4px">Summary <span style="font-weight:normal;color:#6b7280;font-size:13px">(${esc(aiLabel)})</span></h3>
<p style="margin:0 0 12px;line-height:1.5">${esc(s.summary)}</p>
${noOrders ? `<p style="margin:0 0 12px;font-weight:bold">${esc(noOrders)}</p>` : ''}
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="background:#f3f4f6"><th style="${td}text-align:left">Metric</th><th style="${td}text-align:right">This period</th><th style="${td}text-align:right">Previous</th><th style="${td}text-align:right">Change</th></tr>
${tableRows}
</table>
<h3 style="margin:20px 0 4px">Needs attention</h3>
<ul style="margin:0;padding-left:20px;line-height:1.6">${attention.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
${dqNote ? `<p style="margin:16px 0 0;padding:8px 10px;background:#fef3c7;border-radius:4px">${esc(dqNote)}</p>` : ''}
<p style="margin:24px 0 0;color:#9ca3af;font-size:12px">Report #${esc(reportId)} · ${f.is_simulated ? 'simulated data (mock mode) · ' : ''}all numbers calculated by SQL · sent by n8n</p>
</body></html>`;

// ---- Plain text ---------------------------------------------------------------------------------
const text = [
  `${title}${sim}`,
  m.store.name ? oneLine(m.store.name) : '',
  '',
  `Summary (${aiLabel}):`,
  s.summary,
  noOrders,
  '',
  ...ROWS.map(([k, label]) => `${label}: ${val(k, f.changes[k].now)} (previous ${val(k, f.changes[k].before)}, ${changeText(k)})`),
  '',
  'Needs attention:',
  ...attention.map((a) => `- ${a}`),
  dqNote ? `\n${dqNote}` : '',
  '',
  `Report #${reportId}${f.is_simulated ? ' · simulated data (mock mode)' : ''}`,
].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');

const oos = inv.out_of_stock.length;
const slackText = `📊 ${kind} report (${f.period.label}) emailed: ${plural(cur.orders, 'order', 'orders')} · `
  + `${inr.format(f.changes.sales.now)} sales · ${oos} out of stock${f.is_simulated ? '  (SIMULATED)' : ''}`;

return [{
  json: {
    to: m.owner_email,
    from: `"${oneLine(m.store.name)}" <${oneLine(m.store.support_email)}>`,
    subject: oneLine(`${title}${sim}`),
    html,
    text,
    slack_text: slackText,
  },
}];
