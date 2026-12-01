// Prepare Slack message: one summary per new order for the team's Slack channel.
// Runs after "Send confirmation email" OR straight from the false output of "Send customer email?"
// (orders that need review get no customer email, but the team must still hear about them).
// Every number here comes from the validated order or fixed rules, never from the AI.

const o = $('Validate & normalise order').first().json.order;
const v = $('Validate & normalise order').first().json;
const c = $('Classify order').first().json;
const fmt = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: o.currency }).format(Number(n));

let emailStatus = 'not_sent_needs_review';
let emailError = null;
let aiStatus = 'skipped';
if (c.send_customer_email) {
  // "Send confirmation email" is set to continue on error, so a failure arrives here as { error }.
  const r = $('Send confirmation email').first().json;
  emailError = r.error ? String(r.error.message || r.error) : null;
  emailStatus = emailError ? 'failed' : 'sent';
  aiStatus = $('Check AI note (or fallback)').first().json.ai_status;
}

const emailLine = {
  sent: ':white_check_mark: sent',
  failed: `:x: FAILED (${emailError}). Resend manually.`,
  not_sent_needs_review: ':pause_button: not sent (order needs review)',
}[emailStatus];
const icon = c.order_class === 'needs_review' ? ':warning:' : (c.is_high_value ? ':star:' : ':package:');

const lines = [
  `${icon} *New order ${o.order_number}*: ${fmt(o.total_amount)}${o.is_simulated ? '  _(SIMULATED)_' : ''}`,
  `*Customer:* ${o.customer.name}${c.is_new_customer ? ' (new customer)' : ''}`,
  `*Items:* ${o.line_items.map((li) => `${li.quantity} × ${li.title}`).join(', ')}`,
  `*Payment:* ${String(o.payment_status ?? 'unknown').replace(/_/g, ' ')}  ·  *Class:* ${c.class_label}`,
  c.is_high_value ? `*High-value order* (≥ ${fmt(c.high_value_threshold)})` : null,
  `*Confirmation email:* ${emailLine}`,
  c.send_customer_email ? `*Personal note:* ${aiStatus === 'generated' ? 'written by AI (checked)' : 'standard text (' + aiStatus + ')'}` : null,
  (v.warnings || []).length ? `*Warnings:* ${v.warnings.join('; ')}` : null,
].filter(Boolean);

return [{ json: { text: lines.join('\n'), email_status: emailStatus, email_error: emailError, ai_status: aiStatus } }];
