// Build confirmation email: writes the subject, HTML body and plain-text body.
// Every fact in the email (items, quantities, prices, total, address) comes from the
// validated order, never from an AI. All values are HTML-escaped.
//
// The friendly opening line (personal_note) comes from "Check AI note (or fallback)":
// either Groq's checked note or a safe pre-written one. The AI never touches the order facts.

const o = $('Validate & normalise order').first().json.order;
const c = $('Classify order').first().json;
const note = $input.first().json;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmt = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: o.currency }).format(Number(n));

const awaiting = c.order_class === 'awaiting_payment';
// Safety net in case the note is ever missing.
const personalNote = note.personal_note || `Thank you for shopping with ${c.store_name}!`;

const subject = `${o.is_simulated ? '[TEST] ' : ''}${awaiting ? 'We have received your order' : 'Your order is confirmed'} ${o.order_number} - ${c.store_name}`;

const rows = o.line_items.map((li) =>
  `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(li.title)}</td>` +
  `<td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center">${li.quantity}</td>` +
  `<td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${fmt(li.line_total)}</td></tr>`).join('');

const a = o.shipping_address;
const addressLines = a ? [a.name, a.address1, a.address2, [a.city, a.province, a.zip].filter(Boolean).join(', '), a.country].filter(Boolean) : [];
const simBanner = o.is_simulated
  ? '<p style="background:#fff4e5;border:1px solid #f0b46c;padding:8px 10px;font-size:13px">SIMULATED ORDER (mock mode): no real purchase or payment took place.</p>'
  : '';

const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;color:#222">
${simBanner}
<p>Hi ${esc(o.customer.first_name)},</p>
<p>${esc(personalNote)}</p>
<h3 style="margin-bottom:4px">Order ${esc(o.order_number)}</h3>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr><th style="text-align:left;padding:6px 8px;border-bottom:2px solid #ccc">Item</th><th style="padding:6px 8px;border-bottom:2px solid #ccc">Qty</th><th style="text-align:right;padding:6px 8px;border-bottom:2px solid #ccc">Amount</th></tr>
${rows}
<tr><td colspan="2" style="padding:8px;text-align:right"><strong>Total</strong></td><td style="padding:8px;text-align:right"><strong>${fmt(o.total_amount)}</strong></td></tr>
</table>
<p style="font-size:14px"><strong>Payment:</strong> ${esc(String(o.payment_status ?? '').replace(/_/g, ' '))}</p>
${addressLines.length ? `<p style="font-size:14px"><strong>Shipping to:</strong><br>${addressLines.map(esc).join('<br>')}</p>` : ''}
<p style="font-size:13px;color:#666">Questions? Just reply to this email or write to ${esc(c.support_email)}.</p>
</div>`;

const text = [
  o.is_simulated ? 'SIMULATED ORDER (mock mode): no real purchase or payment took place.\n' : '',
  `Hi ${o.customer.first_name},`, '', personalNote, '',
  `Order ${o.order_number}`,
  ...o.line_items.map((li) => `- ${li.title} x ${li.quantity}: ${fmt(li.line_total)}`),
  `Total: ${fmt(o.total_amount)}`,
  `Payment: ${String(o.payment_status ?? '').replace(/_/g, ' ')}`,
  addressLines.length ? `Shipping to: ${addressLines.join(', ')}` : '',
  '', `Questions? Write to ${c.support_email}.`,
].join('\n');

return [{
  json: {
    // Display name in quotes: otherwise "(Demo Store)" is read as an email-header comment and dropped.
    from: `"${String(c.store_name).replace(/["\\]/g, '')}" <${c.support_email}>`,
    to: o.customer.email,
    subject,
    html,
    text,
  },
}];
