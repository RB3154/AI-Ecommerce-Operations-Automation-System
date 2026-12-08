// Ending: already sent. Runs on the false output of "Report is new?". → SUB · Finish run (skipped, no alert).
// "Save report" inserted nothing, because a report for this type and period already exists, so nothing is
// emailed or posted again. This row records that the run stopped on purpose.
const p = $('Set report period').first().json;

return [{
  json: {
    workflow_name: 'business-report',
    event_type: `schedule/${p.report_type}`,
    outcome: 'skipped',
    execution_reference: $execution.id,
    error_message: `The ${p.report_type} report for ${p.label} was already sent; nothing was sent again.`,
    details: { report_type: p.report_type, period_label: p.label, period_start: p.period_start },
    event_row_id: null,
    event_status: null,
  },
}];
