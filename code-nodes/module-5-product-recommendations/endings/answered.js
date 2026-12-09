// Ending: answered. Runs on BOTH outputs of "Update request (answered)": the row (saved) or an error item (not
// saved). The customer gets the reply either way (it is already written).
// outcome: success; partial when the AI picks were not used (fallback) or ranking by meaning was unavailable
// (the customer still got real, rule-checked products); error when the result could not be saved.
// → "Reply" (200) → SUB · Finish run.
const update = $input.first().json;               // { request_row_id, status } or { error } / { message }
const v = $('Validate request').first().json;
const s = $('Save request').first().json;
const c = $('Clean preferences').first().json;
const r = $('Build reply').first().json;          // { body, ranking, problems }
const result = $('Check picks').first().json.result;

const saved = !(update.error || (update.message && !update.request_row_id));
const err = typeof update.error === 'string' ? { message: update.error } : (update.error || {});
const reason = [...new Set([update.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

const nonAiProblems = (r.problems || []).filter((p) => p !== 'ranking_degraded');
let outcome = 'success';
let error_message = null;
if (!saved) {
  outcome = 'error';
  error_message = 'Reply sent but not saved: ' + reason;
} else if (result === 'fallback') {
  outcome = 'partial';
  error_message = 'AI picks not used, fallback sent: ' + (nonAiProblems.join('; ') || 'no reason given');
} else if (r.ranking === 'degraded') {
  outcome = 'partial';
  error_message = 'Ranking by meaning unavailable (Ollama or Qdrant): database order used';
}

return [{
  json: {
    outcome,
    workflow_name: 'product-recommendations',
    event_type: 'recommendation/request',
    execution_reference: $execution.id,
    error_message,
    details: {
      request_id: v.req.request_id,
      request_row_id: s.request_row_id,
      result,
      ranking: r.ranking,
      extraction: c.extraction,
      recommended: r.body.recommendations.map((x) => x.title),
      problems: [...(c.problems || []), ...(r.problems || [])],
      saved,
      is_simulated: true,          // mock store: products come from the simulated catalogue
    },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body: r.body,
  },
}];
