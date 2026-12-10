// Ending: invalid link. Runs on the false output of "Page valid?": a malformed, unknown, used or expired link,
// or a request that is no longer waiting. The page says only "This link is no longer valid."
// → "Respond" (410, text/html) → SUB · Finish run (rejected).
const link = $('Check link').first().json;
return [{
  json: {
    outcome: 'rejected',
    workflow_name: 'refund-decision',
    event_type: 'refund/page',
    execution_reference: $execution.id,
    error_message: link.ok ? 'Link unknown, used, expired or request no longer pending' : 'Malformed link',
    details: { link_format_ok: link.ok === true },
    event_row_id: null,
    event_status: null,
    status_code: 410,
    body: $('Build page').first().json.html,
  },
}];
