// Ending: escalated. Runs after "Slack: needs a person" (SUB · Notify Slack). The holding reply was already
// sent by "Respond 200 (a person will reply)", so there are no reply fields: this goes straight to
// SUB · Finish run. success = saved, customer told, team alerted. partial = saved and customer told, but the
// Slack alert failed. error = the escalation could not be saved (the row stays 'received'): a person must check.
const v = $('Validate message').first().json;
const s = $('Save message').first().json;
const d = $('Decide route').first().json;            // form is null when the AI was off or failed
const e = $('Escalation').first().json;
const slack = $input.first().json;                   // { slack_ok, slack_error } from SUB · Notify Slack
// The Respond node passes on whichever "Update conversation (escalated)" output reached it: the row or an error.
const update = $('Respond 200 (a person will reply)').first().json;

const saved = !(update.error || (update.message && !update.conversation_id));
const err = typeof update.error === 'string' ? { message: update.error } : (update.error || {});
const reason = [...new Set([update.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

let outcome = 'success';
let error_message = null;
if (!saved) {
  outcome = 'error';
  error_message = slack.slack_ok
    ? `Escalation not saved (customer told, team alerted): ${reason}`
    : `Escalation not saved (customer told): ${reason}; the Slack alert failed too: ${slack.slack_error}`;
} else if (!slack.slack_ok) {
  outcome = 'partial';
  error_message = `Escalation saved and customer told, but the Slack alert failed: ${slack.slack_error}`;
}

return [{
  json: {
    outcome,
    workflow_name: 'customer-support',
    event_type: 'support/message',
    execution_reference: $execution.id,
    error_message,
    details: {
      message_id: v.msg.message_id,
      conversation_id: s.conversation_id,
      outcome: 'escalated',
      reason: e.reason,
      intent: d.form?.intent ?? null,
      confidence: d.form?.confidence ?? null,
      slack_ok: slack.slack_ok,
      saved,
      is_simulated: true,          // mock store: no real Shopify data or action involved
    },
    event_row_id: null,
    event_status: null,
    status_code: null,             // the reply was already sent
    body: null,
  },
}];
