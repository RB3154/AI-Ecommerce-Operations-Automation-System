// Ending: processed. The happy path: Shopify was already answered by "Respond 200 Accepted", so there are no
// reply fields and this goes straight to SUB · Finish run. It has TWO inputs:
//   - from "Slack: inventory alert" (the status changed, so an alert was sent), or
//   - from the false output of "Alert needed?" (the status did not change, so there was no alert).
// success = stock saved (and the alert, if any, was posted). partial = stock saved, but Slack failed.
const v = $('Validate inventory update').first().json;
const g = v.guard || {};
const d = $('Decide alert').first().json;
const slack = d.alert ? $input.first().json : null;   // { slack_ok, slack_error } from SUB · Notify Slack
const slackFailed = slack !== null && !slack.slack_ok;

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    outcome: slackFailed ? 'partial' : 'success',
    execution_reference: $execution.id,
    error_message: slackFailed ? `Slack alert failed: ${slack.slack_error}` : null,
    details: {
      product_id: d.product_id,
      sku: d.sku,
      previous_quantity: d.previous_quantity,
      current_quantity: d.current_quantity,
      threshold: d.threshold,
      previous_status: d.previous_status,
      current_status: d.current_status,
      alert_type: d.alert_type,          // null = no status change, no alert
      slack_ok: slack ? slack.slack_ok : null,
      is_simulated: v.update.is_simulated,
    },
    // The stock level IS saved, so the event is completed even if Slack failed.
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
    status_code: null,             // the reply was already sent
    body: null,
  },
}];
