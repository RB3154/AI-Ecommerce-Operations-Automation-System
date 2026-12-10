// Module 3a · Return requests
// n8n node: "Build messages" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Writes the customer email, the Slack message and the webhook reply from FIXED wording (no AI text), so a
// message can never promise or mention a refund before a person approves it.
// Input:  the row from "Save verdict". Reads "Make approval link" (verdict + links), "Get order", "Validate request".
// Output: { email: { to, subject, text }, slack_text, reply_body }
// Slack: customer text is escaped (& < >) and cut to 200 characters, so it can't ping @channel or fake a link.
// The Approve/Reject links are Slack mrkdwn links (Block Kit buttons would need Slack to reach localhost).

const MAX_SLACK_TEXT = 200;

const v = $('Make approval link').first().json;
const order = $('Get order').first().json;
const req = $('Validate request').first().json.req;
const line = order.line || {};

const slackSafe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
function rupees(n) {
  const num = Number(n);
  const whole = Number.isInteger(num);
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}
const expiry = v.expires_at ? new Date(v.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '';

// --- Customer email (plain text)
const product = `${line.title} (order ${order.order_number})`;
const email = v.needs_approval
  ? {
    subject: `We received your return request for order ${order.order_number}`,
    text: `Hi ${order.customer_first_name},\n\nWe received your return request for ${product}.\n`
      + 'A team member will review it and email you with the next steps.\n\n'
      + `Your request reference: ${req.request_reference}\n\nStride & Sound support`,
  }
  : {
    subject: `About your return request for order ${order.order_number}`,
    text: `Hi ${order.customer_first_name},\n\nThank you for your return request for ${product}.\n`
      + `Unfortunately it can't be accepted: ${v.eligibility_notes}\n\n`
      + 'If you think this is a mistake, just reply to this email and a team member will look at it.\n\n'
      + `Your request reference: ${req.request_reference}\n\nStride & Sound support`,
  };

// --- Slack (mrkdwn)
const lines = [
  `🔄 Return request ${slackSafe(req.request_reference)} · order ${order.order_number} · ${slackSafe(line.title)} ×${line.quantity}`,
  `Reason: "${cut(slackSafe(req.reason), MAX_SLACK_TEXT)}"`,
  `Category: ${v.category ?? 'none'} (AI: ${v.ai}) · Wants: ${req.requested_resolution}`,
  `Status: ${v.eligibility_status} (${v.rule}) · ${v.eligibility_notes}`,
];
if (v.refund_amount !== null && v.refund_amount !== undefined) lines.push(`Amount (simulated): ${rupees(v.refund_amount)}`);
lines.push(v.needs_approval
  ? `<${v.approve_url}|✅ Approve>    <${v.reject_url}|❌ Reject>    (link works once, until ${expiry})`
  : 'No action needed (ineligible).');

return [{
  json: {
    email: { to: order.customer_email, ...email },
    slack_text: lines.join('\n'),
    reply_body: {
      status: 'received',
      request_reference: req.request_reference,
      eligibility_status: v.eligibility_status,
      message: v.needs_approval
        ? 'We received your return request. A team member will review it and email you.'
        : `Your return request is not eligible: ${v.eligibility_notes}`,
      simulated: true,
    },
  },
}];
