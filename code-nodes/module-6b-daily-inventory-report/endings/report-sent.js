// Ending: report sent. Runs after "Slack: daily report". → SUB · Finish run (no reply: this is a scheduled run).
// success = report built and posted. partial = report built, but Slack failed (the numbers are still in this log row).
const f = $('Build report facts').first().json;
const s = $('Check AI summary (or fallback)').first().json;
const slack = $input.first().json;           // { slack_ok, slack_error } from SUB · Notify Slack

return [{
  json: {
    workflow_name: 'daily-inventory-report',
    event_type: 'schedule/daily',
    outcome: slack.slack_ok ? 'success' : 'partial',
    execution_reference: $execution.id,
    error_message: slack.slack_ok ? null : `Slack report failed: ${slack.slack_error}`,
    details: {
      period_start: f.report.period_start,
      period_end: f.report.period_end,
      totals: f.report.totals,
      out_of_stock: f.report.out_of_stock.map((p) => p.sku),
      low_stock: f.report.low_stock.map((p) => p.sku),
      watch: f.report.watch.map((p) => p.sku),
      ai_status: s.ai_status,
      ai_problems: s.ai_problems,
      summary: s.summary,
      slack_ok: slack.slack_ok,
      is_simulated: f.is_simulated,
    },
    event_row_id: null,      // a scheduled run has no webhook delivery to close
    event_status: null,
  },
}];
