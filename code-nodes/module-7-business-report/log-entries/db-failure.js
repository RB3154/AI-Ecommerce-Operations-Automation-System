// Log entry: DB failure. Runs on the Error output of "Get business metrics" (and of "Save report").
// No report could be built or saved, so nothing is emailed or posted; the failure is recorded here.
const e = $input.first().json;
const p = $('Set report period').first().json;
const reason = [e.message, e.error?.description].filter(Boolean).join(': ') || 'unknown error';
let saveFailed = false;   // true when the error came from "Save report" (it only runs after the metrics query worked)
try { saveFailed = $('Save report').isExecuted; } catch (err) { saveFailed = false; }

return [{
  json: {
    workflow_name: 'business-report',
    event_type: `schedule/${p.report_type}`,
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: (saveFailed ? 'Saving the report failed: ' : 'Business metrics query failed: ') + reason,
    details: { report_type: p.report_type, period_label: p.label, period_start: p.period_start },
    event_row_id: null,      // a scheduled run has no webhook delivery to close
    event_status: null,
  },
}];
