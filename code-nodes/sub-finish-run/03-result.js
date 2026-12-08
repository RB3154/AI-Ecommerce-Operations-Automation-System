// SUB · Finish run → "Result" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Input: the "Log" call's output: { log_id, events_closed }, or { error } ("Log" continues on error, so a
// database outage never fails the calling module's run; the alert, if any, went out before the log).
// Output: { logged, alerted }, so the calling module's execution shows what the paperwork did.

const log = $input.first().json;
const slack = $('Alert on Slack');

return [{
  json: {
    logged: !log.error && log.log_id != null,
    alerted: slack.isExecuted ? slack.first().json.slack_ok === true : false,
  },
}];
