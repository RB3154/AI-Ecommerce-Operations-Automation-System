// Ending: invalid. Runs on the false output of "Message valid?" (the message failed "Validate message";
// nothing was saved). Goes to the shared "Reply" node (400), then SUB · Finish run (rejected: no alert).
// The customer's words and email are NOT copied into the log: they belong in support_conversations only.
const v = $('Validate message').first().json;

return [{
  json: {
    outcome: 'rejected',
    workflow_name: 'customer-support',
    event_type: 'support/message',
    execution_reference: $execution.id,
    error_message: 'Invalid support message: ' + v.errors.join('; '),
    details: { message_id: v.msg.message_id || null, errors: v.errors },
    event_row_id: null,      // support messages don't go through the Shopify webhook guard
    event_status: null,
    status_code: 400,
    body: { status: 'invalid', errors: v.errors },
  },
}];
