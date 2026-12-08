// Ending: context failed. Runs on the Error output of "Get customer context": the message IS saved (status
// received) but could not be answered. → "Reply" (500) → SUB · Finish run (error: Slack alert, then log).
// A resend after 5 minutes is processed again ("Save message" lets a stuck 'received' row run again),
// which is why the reply asks the customer to try again in a few minutes.
const e = $input.first().json;
const v = $('Validate message').first().json;
const s = $('Save message').first().json;

// n8n hands errors over in different shapes: {message}, {error: "msg"} or {error: {message, description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    outcome: 'error',
    workflow_name: 'customer-support',
    event_type: 'support/message',
    execution_reference: $execution.id,
    error_message: 'Reading the customer context failed: ' + reason,
    details: { message_id: v.msg.message_id, conversation_id: s.conversation_id },
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: { status: 'error', reason: "Sorry, we couldn't process your message right now. Please try again in a few minutes." },
  },
}];
