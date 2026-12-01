// SUB · Notify Slack → "Report result"
// Turns Slack's reply into a simple answer for the calling workflow:
//   slack_ok: true/false, slack_error: the reason (or null).
// "Post to Slack" is set to continue on error, so a failure arrives here as { error }.

const r = $input.first().json;
const failed = Boolean(r.error) || r.ok === false;

return [{
  json: {
    slack_ok: !failed,
    slack_error: failed ? String(r.error?.message || r.error || 'Slack API returned ok=false') : null,
  },
}];
