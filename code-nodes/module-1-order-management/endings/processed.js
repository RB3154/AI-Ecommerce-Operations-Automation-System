// Ending: processed. Runs after "Slack: new order" (the happy path). Shopify was already answered by
// "Respond 200 Accepted", so there are no reply fields and this goes straight to SUB · Finish run.
// success = order saved, email + Slack fine. partial = order saved, but the email or Slack failed.
const v = $('Validate & normalise order').first().json;
const o = v.order;
const g = v.guard || {};
const c = $('Classify order').first().json;
const p = $('Prepare Slack message').first().json;
const slack = $input.first().json;           // { slack_ok, slack_error } from SUB · Notify Slack

const problems = [];
if (p.email_status === 'failed') problems.push(`Confirmation email failed: ${p.email_error}`);
if (!slack.slack_ok) problems.push(`Slack notification failed: ${slack.slack_error}`);

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    outcome: problems.length ? 'partial' : 'success',
    execution_reference: $execution.id,
    error_message: problems.length ? problems.join('; ') : null,
    details: {
      order_db_id: c.order_db_id,
      shopify_order_id: o.shopify_order_id,
      order_number: o.order_number,
      order_class: c.order_class,
      is_high_value: c.is_high_value,
      is_new_customer: c.is_new_customer,
      is_simulated: o.is_simulated,
      email_status: p.email_status,
      ai_status: p.ai_status,
      slack_ok: slack.slack_ok,
      warnings: v.warnings,
    },
    // The order IS stored, so the event is completed even if the email or Slack failed
    // (marking it failed would let a Shopify retry send a second confirmation).
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
    status_code: null,             // the reply was already sent
    body: null,
  },
}];
