// Ending: page shown. Runs on the true output of "Page valid?": the confirm page for a valid link.
// Showing the page changes nothing (the link is used only when the decision is confirmed).
// → "Respond" (200, text/html) → SUB · Finish run (success). The token is never logged.
const p = $('Build page').first().json;
return [{
  json: {
    outcome: 'success',
    workflow_name: 'refund-decision',
    event_type: 'refund/page',
    execution_reference: $execution.id,
    error_message: null,
    details: { action: $('Check link').first().json.action },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body: p.html,
  },
}];
