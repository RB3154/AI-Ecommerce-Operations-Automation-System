// Module 3b · Refund decision
// n8n node: "Build page" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// The page the approver sees after clicking Approve or Reject in Slack.
// Input:  the row from "Find link" (empty item when the link is not valid). Reads "Check link".
// Output: { html, valid }
// - valid: the request summary, a "Simulated" banner and a form (name; reason, required when rejecting)
//   that POSTs to the ABSOLUTE decision URL: n8n shows webhook HTML inside a sandboxed iframe, where a
//   relative form action does not work.
// - not valid: one sentence, nothing about the request (no order number, name or amount).
// Every value goes through escapeHtml(): product titles, notes and the customer's words are data, never markup.
// The customer's own words come BEFORE the AI's guess, so a reason written to steer the AI can't hide what the
// customer actually said (security review M1).

const link = $('Check link').first().json;
const s = $input.first().json || {};
const valid = link.ok === true && Boolean(s.request_row_id);

const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
function rupees(n) {
  const num = Number(n);
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(num) ? 0 : 2, maximumFractionDigits: 2 });
}
const shell = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}
.banner{background:#fff8c5;border:1px solid #d4a72c;padding:10px 12px;border-radius:6px;margin:16px 0}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px}dt{color:#59636e}dd{margin:0}
label{display:block;margin-top:14px;font-weight:600}input[type=text],textarea{width:100%;padding:8px;box-sizing:border-box;font:inherit}
button{margin-top:18px;padding:10px 18px;font:inherit;border:0;border-radius:6px;color:#fff;background:${link.action === 'reject' ? '#cf222e' : '#1a7f37'};cursor:pointer}</style>
</head><body>${body}</body></html>`;

let html;
if (!valid) {
  html = shell('Link not valid', '<h1>This link is no longer valid.</h1><p>It may have been used already or have expired.</p>');
} else {
  const approve = link.action === 'approve';
  const title = approve ? 'Approve this refund?' : 'Reject this return?';
  const amount = s.refund_amount === null || s.refund_amount === undefined ? 'No money (exchange or store credit)' : rupees(s.refund_amount);
  const action = `${String(s.decision_base_url || 'http://localhost:5679').replace(/\/+$/, '')}/webhook/refund-decision`;
  html = shell(title, `<h1>${title}</h1>
<div class="banner">Simulated: no real money moves (mock mode).</div>
<dl>
<dt>Request</dt><dd>${escapeHtml(s.request_reference)}</dd>
<dt>Customer</dt><dd>${escapeHtml(s.customer_first_name)}</dd>
<dt>Order</dt><dd>${escapeHtml(s.order_number)}</dd>
<dt>Product</dt><dd>${escapeHtml(s.product_title)} ×${escapeHtml(s.quantity)}</dd>
<dt>Customer's words</dt><dd>${escapeHtml(s.return_reason)}</dd>
${s.additional_info ? `<dt>Extra details</dt><dd>${escapeHtml(s.additional_info)}</dd>
` : ''}<dt>AI's guess</dt><dd>${escapeHtml(s.category ?? 'not sorted')} (check it against the customer's words)</dd>
<dt>Wants</dt><dd>${escapeHtml(s.requested_resolution)}</dd>
<dt>Check</dt><dd>${escapeHtml(s.eligibility_status)}: ${escapeHtml(s.eligibility_notes)}</dd>
<dt>Amount</dt><dd>${escapeHtml(amount)}</dd>
</dl>
<form method="POST" action="${escapeHtml(action)}">
<input type="hidden" name="token" value="${escapeHtml(link.token)}">
<input type="hidden" name="action" value="${escapeHtml(link.action)}">
<label for="name">Your name</label>
<input type="text" id="name" name="name" maxlength="100" required>
<label for="reason">${approve ? 'Note (optional)' : 'Reason for the customer'}</label>
<textarea id="reason" name="reason" rows="3" maxlength="500"${approve ? '' : ' required'}></textarea>
<button type="submit">${approve ? 'Confirm approval' : 'Confirm rejection'}</button>
</form>`);
}

return [{ json: { html, valid } }];
