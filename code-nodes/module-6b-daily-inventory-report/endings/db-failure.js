// Ending: DB failure. Runs on the Error output of "Get inventory snapshot". → SUB · Finish run
// (error: Slack alert first, then log). No report could be built, so no daily report is posted.
const e = $input.first().json;
// n8n hands errors over in different shapes: {message}, {error: "msg"} or {message, error: {description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'daily-inventory-report',
    event_type: 'schedule/daily',
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: 'Inventory snapshot query failed: ' + reason,
    details: {},
    event_row_id: null,
    event_status: null,
  },
}];
