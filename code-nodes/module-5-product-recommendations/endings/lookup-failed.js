// Ending: lookup failed. Runs on the Error output of "Get customer context" or "Find matching products": the
// request is saved (status received) but could not be answered. The caller gets a generic message; the reason
// goes only to the log and the Slack alert. A resend after 5 minutes is processed again ("Save request").
// → "Reply" (500) → SUB · Finish run (error: Slack alert, then log).
const e = $input.first().json;
const v = $('Validate request').first().json;
const s = $('Save request').first().json;

const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    outcome: 'error',
    workflow_name: 'product-recommendations',
    event_type: 'recommendation/request',
    execution_reference: $execution.id,
    error_message: 'Looking up the customer or products failed: ' + reason,
    details: { request_id: v.req.request_id, request_row_id: s.request_row_id },
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: { status: 'error', message: 'Something went wrong, please try again.' },
  },
}];
