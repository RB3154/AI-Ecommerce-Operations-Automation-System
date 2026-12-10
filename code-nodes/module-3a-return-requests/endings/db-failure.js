// Ending: database failure. Runs on the Error output of "Check duplicate", "Get order", "Save request" or
// "Save verdict". → "Reply" (500) → SUB · Finish run (error: Slack alert, then log).
// The reason goes to error_message (first line only, in the alert); the customer gets a plain message.
const e = $input.first().json;
const req = $('Validate request').first().json.req;
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';
return [{
  json: {
    outcome: 'error',
    workflow_name: 'return-requests',
    event_type: 'return/request',
    execution_reference: $execution.id,
    error_message: 'Return request database step failed: ' + reason,
    details: { request_reference: req.request_reference },
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: { status: 'error', message: 'Something went wrong, please try again.' },
  },
}];
