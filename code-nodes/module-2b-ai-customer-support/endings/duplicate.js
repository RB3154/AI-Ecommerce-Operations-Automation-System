// Ending: duplicate. Runs on the false output of "Message is new?": the same message_id came in again
// (double click, retry), so it was not saved or answered a second time. → "Reply" (200) → SUB · Finish run.
// (A message stuck at 'received' for over 5 minutes is NOT a duplicate: "Save message" lets it run again.)
const v = $('Validate message').first().json;
const s = $('Save message').first().json;          // { conversation_id, is_new: false, previous_reply, previous_status }

return [{
  json: {
    outcome: 'skipped',
    workflow_name: 'customer-support',
    event_type: 'support/message',
    execution_reference: $execution.id,
    error_message: null,
    details: { message_id: v.msg.message_id, conversation_id: s.conversation_id, previous_status: s.previous_status },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body: {
      status: 'duplicate',
      conversation_status: s.previous_status,
      reply: s.previous_reply || 'We already received this message and are working on it.',
    },
  },
}];
