// Ending: DB failure. Runs on the Error output of "Get business metrics" (and of "Save report"). → SUB · Finish run
// (error: Slack alert first, then log). No report could be built or saved, so nothing is emailed or posted.
const e = $input.first().json;
const p = $('Set report period').first().json;
// n8n hands errors over in different shapes: {message}, {error: "msg"} or {message, error: {description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';
let saveFailed = false;   // true when the error came from "Save report" (it only runs after the metrics query worked)
try { saveFailed = $('Save report').isExecuted; } catch (err) { saveFailed = false; }

return [{
  json: {
    workflow_name: 'business-report',
    event_type: `schedule/${p.report_type}`,
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: (saveFailed ? 'Saving the report failed: ' : 'Business metrics query failed: ') + reason,
    details: { report_type: p.report_type, period_label: p.label, period_start: p.period_start },
    event_row_id: null,      // a scheduled run has no webhook delivery to close
    event_status: null,
  },
}];
