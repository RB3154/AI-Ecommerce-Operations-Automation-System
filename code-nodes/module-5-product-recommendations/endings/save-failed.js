// Ending: save failed. Runs on the Error output of "Save request": the request could not be stored, so it was
// not processed. The caller gets a generic message; the reason goes only to the log and the Slack alert.
// → "Reply" (500) → SUB · Finish run (error: Slack alert, then log).
const e = $input.first().json;
const v = $('Validate request').first().json;

// n8n hands errors over in different shapes: {message}, {error: "msg"} or {error: {message, description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    outcome: 'error',
    workflow_name: 'product-recommendations',
    event_type: 'recommendation/request',
    execution_reference: $execution.id,
    error_message: 'Saving the recommendation request failed: ' + reason,
    details: { request_id: v.req.request_id },
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: { status: 'error', message: 'Something went wrong, please try again.' },
  },
}];
