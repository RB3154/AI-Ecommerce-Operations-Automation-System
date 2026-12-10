// Ending: decided. Runs after "Slack: decision". The decision is recorded and, for an approved refund, the
// simulated refund is saved and verified. success = email and Slack worked; partial = one of them failed.
// → "Respond" (200, the result page) → SUB · Finish run.
const rec = $('Record decision').first().json;
const val = $('Validate decision').first().json;
const msg = $('Build messages').first().json;
const mail = $('Send customer email').first().json;
const slack = $('Slack: decision').first().json;
const ran = (name) => { try { return $(name).isExecuted === true; } catch { return false; } };
const saved = ran('Save refund result') ? $('Save refund result').first().json : {};

const email_sent = !mail.error;
const slack_ok = slack.slack_ok === true;
const problems = [];
if (!email_sent) problems.push('customer email failed: ' + (typeof mail.error === 'string' ? mail.error : (mail.error?.message || 'unknown error')));
if (!slack_ok) problems.push('Slack failed: ' + (slack.slack_error || 'unknown error'));

return [{
  json: {
    outcome: problems.length ? 'partial' : 'success',
    workflow_name: 'refund-decision',
    event_type: 'refund/decision',
    execution_reference: $execution.id,
    error_message: problems.length ? problems.join('; ') : null,
    details: {
      request_row_id: rec.request_row_id,
      request_reference: rec.request_reference,
      decision: rec.decision,
      decided_by: val.decided_by,
      refund_status: saved.refund_status ?? null,
      refund_reference: saved.refund_reference ?? null,
      email_sent,
      slack_ok,
      is_simulated: true,          // mock store: any refund is simulated
    },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body: msg.page_html,
  },
}];
