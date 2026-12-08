// SUB · Finish run → "Prepare" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// The paperwork at the end of every module's run. A module sends ONE item (its "Ending" node):
//   { outcome, workflow_name, event_type, execution_reference, error_message, details, event_row_id, event_status }
//   (webhook modules also send status_code and body, for their reply node: ignored here)
// outcome: success | skipped | partial | rejected | error. This node turns it into the log status and,
// for an error, a short Slack alert text. The "Kind of ending" Switch then routes on outcome.
// Output: the whitelisted log fields + execution_status + alert (true/false) + text (the alert, or null).

const STATUS = {
  success: 'success',             // all done
  skipped: 'skipped_duplicate',   // duplicate or already done
  partial: 'partial',             // main job done, a side step (a Slack message, an email) failed
  rejected: 'failed',             // the sender's request was bad (400 / 401): their problem, no alert
  error: 'failed',                // OUR side broke (database down, ...): a person must look → alert
};
const ALERT_CHARS = 200;

const e = $input.first().json;
const known = Object.prototype.hasOwnProperty.call(STATUS, e.outcome);

// A typo in a module's outcome must not hide a problem: log it as failed and alert.
let error_message = e.error_message ?? null;
if (!known) error_message = `Unknown outcome "${e.outcome}"` + (error_message ? `: ${error_message}` : '');

const alert = !known || e.outcome === 'error';

// The alert never carries customer text or SQL: n8n's Postgres errors can include the query (with the
// customer's message in it) after the first line, so only the first line, cut short, goes to Slack.
const firstLine = String(error_message || 'no error message').split(/\r?\n/)[0].slice(0, ALERT_CHARS);
const text = alert ? `ALERT ${e.workflow_name} failed: ${firstLine} (execution ${e.execution_reference})` : null;

return [{
  json: {
    outcome: e.outcome,
    workflow_name: e.workflow_name,
    event_type: e.event_type,
    execution_reference: e.execution_reference,
    execution_status: known ? STATUS[e.outcome] : 'failed',
    error_message,
    details: e.details ?? {},
    event_row_id: e.event_row_id ?? null,     // webhook guard (Modules 1 and 6a): passed through unchanged
    event_status: e.event_status ?? null,
    alert,
    text,
  },
}];
