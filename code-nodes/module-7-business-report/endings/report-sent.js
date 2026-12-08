// Ending: report sent. Runs after "Slack: report ping". → SUB · Finish run.
// success = the report was saved, emailed and pinged. partial = saved, but the email and/or the Slack ping
// failed (the report is still in the reports table, and its numbers are in this log row).
const p = $('Set report period').first().json;
const f = $('Build report facts').first().json;
const s = $('Check AI summary (or fallback)').first().json;
const email = $('Send report email').first().json;   // has "error" when sending failed (the node continues on error)
const slack = $input.first().json;                     // { slack_ok, slack_error } from SUB · Notify Slack

const emailSent = !email.error;
const problems = [];
if (!emailSent) problems.push(`Email failed: ${email.error?.message || email.error}`);
if (!slack.slack_ok) problems.push(`Slack ping failed: ${slack.slack_error}`);

return [{
  json: {
    workflow_name: 'business-report',
    event_type: `schedule/${p.report_type}`,
    outcome: problems.length ? 'partial' : 'success',
    execution_reference: $execution.id,
    error_message: problems.length ? problems.join('; ') : null,
    details: {
      report_id: $('Save report').first().json.id,
      report_type: p.report_type,
      period_label: p.label,
      period_start: p.period_start,
      orders: f.metrics.current.orders,
      sales: f.metrics.current.sales,
      ai_status: s.ai_status,
      ai_problems: s.ai_problems,
      email_sent: emailSent,
      slack_ok: slack.slack_ok,
      is_simulated: f.is_simulated,
    },
    event_row_id: null,      // a scheduled run has no webhook delivery to close
    event_status: null,
  },
}];
