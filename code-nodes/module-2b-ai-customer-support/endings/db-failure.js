// Ending: save failed. Runs on the Error output of "Save message": the message could not be stored, so it
// was not answered. → "Reply" (500) → SUB · Finish run (error: Slack alert, then log).
const e = $input.first().json;
const v = $('Validate message').first().json;

// n8n hands errors over in different shapes: {message}, {error: "msg"} or {error: {message, description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    outcome: 'error',
    workflow_name: 'customer-support',
    event_type: 'support/message',
    execution_reference: $execution.id,
    error_message: 'Saving the support message failed: ' + reason,
    details: { message_id: v.msg.message_id },
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: { status: 'error', reason: 'Message could not be saved, please try again' },
  },
}];
