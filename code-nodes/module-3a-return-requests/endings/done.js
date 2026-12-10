// Ending: done. Runs after "Slack: return request" (SUB · Notify Slack's { slack_ok, slack_error }).
// The verdict is saved; the email and Slack were tried (both set to continue on error).
// success = everything worked; partial = the email or Slack failed (the request is still saved and waiting);
// error = the verdict was not saved. → "Reply" (201) → SUB · Finish run.
// details never carry the token or the links.
const v = $('Make approval link').first().json;
const saved = $('Save verdict').first().json;
const mail = $('Send customer email').first().json;
const slack = $('Slack: return request').first().json;
const req = $('Validate request').first().json.req;

const verdictSaved = Boolean(saved.request_row_id);
const email_sent = !mail.error;
const slack_ok = slack.slack_ok === true;
const mailErr = typeof mail.error === 'string' ? mail.error : (mail.error?.message || 'unknown error');

const problems = [];
if (!verdictSaved) problems.push('verdict not saved (request no longer pending_verification)');
if (!email_sent) problems.push('customer email failed: ' + mailErr);
if (!slack_ok) problems.push('Slack failed: ' + (slack.slack_error || 'unknown error'));

return [{
  json: {
    outcome: !verdictSaved ? 'error' : (problems.length ? 'partial' : 'success'),
    workflow_name: 'return-requests',
    event_type: 'return/request',
    execution_reference: $execution.id,
    error_message: problems.length ? problems.join('; ') : null,
    details: {
      request_reference: req.request_reference,
      request_row_id: v.request_row_id,
      eligibility_status: v.eligibility_status,
      rule: v.rule,
      ai: v.ai,
      category: v.category,
      email_sent,
      slack_ok,
      is_simulated: true,          // mock store: the order and any refund are simulated
    },
    event_row_id: null,
    event_status: null,
    status_code: 201,
    body: $('Build messages').first().json.reply_body,
  },
}];
