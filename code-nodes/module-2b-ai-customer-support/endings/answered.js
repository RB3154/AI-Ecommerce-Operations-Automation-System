// Ending: answered. Runs on BOTH outputs of "Update conversation (answered)": the row (saved) or an error
// item (not saved). The customer gets the checked reply either way (it is already written); if it was not
// saved, the outcome is error so a person checks the row left at 'received'. → "Reply" (200) → SUB · Finish run.
const update = $input.first().json;               // { conversation_id, conversation_status } or { error } / { message }
const v = $('Validate message').first().json;
const s = $('Save message').first().json;
const d = $('Decide route').first().json;
const c = $('Check reply').first().json;

const saved = !(update.error || (update.message && !update.conversation_id));
const err = typeof update.error === 'string' ? { message: update.error } : (update.error || {});
const reason = [...new Set([update.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    outcome: saved ? 'success' : 'error',
    workflow_name: 'customer-support',
    event_type: 'support/message',
    execution_reference: $execution.id,
    error_message: saved ? null : 'Answer sent but not saved: ' + reason,
    details: {
      message_id: v.msg.message_id,
      conversation_id: s.conversation_id,
      outcome: 'answered',
      intent: d.form?.intent ?? null,
      confidence: d.form?.confidence ?? null,
      tools_used: c.tools_used,
      sources: c.sources,
      saved,
      is_simulated: true,          // mock store: answers come from simulated orders and products
    },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body: { status: 'answered', reply: c.reply },
  },
}];
