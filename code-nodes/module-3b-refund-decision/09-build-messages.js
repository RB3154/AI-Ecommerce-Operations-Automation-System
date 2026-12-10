// Module 3b · Refund decision
// n8n node: "Build messages" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Verifies the refund (when there was one) and writes the customer email, the Slack message and the result
// page from FIXED wording.
// Input:  the row from "Save refund result" (refund) or from "Record decision" (no refund).
//         Reads "Record decision", "Validate decision" and, when they ran, "Simulate refund" + "Save refund result".
// Output: { verified, email: { to, subject, text }, slack_text, page_html }
// verified: the row read back from the database says 'simulated' with the SAME reference this run made
//           (always true when no refund was needed). "Verified?" sends false to the refund-failed ending,
//           and then the customer is told nothing about a refund.
// Approver text (name, reason) is escaped for Slack and for HTML.

const rec = $('Record decision').first().json;
const val = $('Validate decision').first().json;
const ran = (name) => { try { return $(name).isExecuted === true; } catch { return false; } };

const isRefund = rec.decision === 'approved' && rec.requested_resolution === 'refund';
const sim = isRefund && ran('Simulate refund') ? $('Simulate refund').first().json : null;
const saved = isRefund && ran('Save refund result') ? $('Save refund result').first().json : null;
const verified = !isRefund
  || Boolean(sim && saved && saved.refund_status === 'simulated' && saved.refund_reference === sim.refund_reference);

const slackSafe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
function rupees(n) {
  const num = Number(n);
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(num) ? 0 : 2, maximumFractionDigits: 2 });
}

const who = val.decided_by;
const ref = rec.request_reference;
const product = `${rec.product_title} (order ${rec.order_number})`;
const sign = '\n\nStride & Sound support';
const resolutionWords = { exchange: 'an exchange', store_credit: 'store credit' };

let email; let slack; let result;
if (rec.decision === 'rejected') {
  email = {
    subject: `About your return request for order ${rec.order_number}`,
    text: `Hi ${rec.customer_first_name},\n\nWe looked at your return request for ${product} and, unfortunately, `
      + `we can't approve it.\n\nReason from our team: ${val.notes}\n\n`
      + 'If you have questions, just reply to this email.' + sign,
  };
  slack = `❌ Rejected by ${slackSafe(who)} · ${slackSafe(ref)} · "${slackSafe(val.notes)}"`;
  result = `<h1>Rejected</h1><p>Reason sent to the customer: ${escapeHtml(val.notes)}</p>`;
} else if (isRefund) {
  const money = `${rupees(rec.refund_amount)} (simulated refund, reference ${sim ? sim.refund_reference : 'none'})`;
  email = {
    subject: `Your refund for order ${rec.order_number} has been approved`,
    text: `Hi ${rec.customer_first_name},\n\nGood news: your return of ${product} has been approved.\n\n`
      + `Refund: ${money}.\nThis is a demo store, so no real money moves. In a real store the refund would reach `
      + 'your original payment method in 5 to 7 business days.' + sign,
  };
  slack = `✅ Approved by ${slackSafe(who)} · ${slackSafe(ref)} · ${rupees(rec.refund_amount)} simulated refund ${sim ? sim.refund_reference : ''}`;
  result = `<h1>Approved</h1><p>${escapeHtml(money)}</p><p>The customer will be emailed.</p>`;
} else {
  const what = resolutionWords[rec.requested_resolution] || rec.requested_resolution;
  email = {
    subject: `Your return for order ${rec.order_number} has been approved`,
    text: `Hi ${rec.customer_first_name},\n\nGood news: your return of ${product} has been approved for ${what}.\n`
      + 'A team member will email you the next steps.' + sign,
  };
  slack = `✅ Approved by ${slackSafe(who)} · ${slackSafe(ref)} · ${rec.requested_resolution} (no money moves)`;
  result = `<h1>Approved</h1><p>Approved for ${escapeHtml(what)} (no money moves). The customer will be emailed.</p>`;
}
if (val.notes && rec.decision === 'approved') slack += ` · note: "${slackSafe(val.notes)}"`;

const page_html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Decision recorded</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}</style></head>
<body>${result}<p>Request ${escapeHtml(ref)} · decided by ${escapeHtml(who)}.</p></body></html>`;

return [{ json: { verified, email: { to: rec.customer_email, ...email }, slack_text: slack, page_html } }];
