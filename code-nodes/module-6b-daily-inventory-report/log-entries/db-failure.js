// Log entry: DB failure. Runs on the Error output of "Get inventory snapshot".
// No report could be built, so nothing is posted to Slack; the failure is recorded here.
const e = $input.first().json;
const reason = [e.message, e.error?.description].filter(Boolean).join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'daily-inventory-report',
    event_type: 'schedule/daily',
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: 'Inventory snapshot query failed: ' + reason,
    details: {},
    event_row_id: null,
    event_status: null,
  },
}];
