// Ending: no match. Runs on BOTH outputs of "Update request (no match)": the row (saved) or an error item (not
// saved). The customer gets the no-match reply either way (it is already written); if it was not saved, the
// outcome is error so a person checks the row left at 'received'. → "Reply" (200) → SUB · Finish run.
const update = $input.first().json;               // { request_row_id, status } or { error } / { message }
const v = $('Validate request').first().json;
const s = $('Save request').first().json;
const c = $('Clean preferences').first().json;
const body = $('Build no-match reply').first().json;

const saved = !(update.error || (update.message && !update.request_row_id));
const err = typeof update.error === 'string' ? { message: update.error } : (update.error || {});
const reason = [...new Set([update.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    outcome: saved ? 'success' : 'error',
    workflow_name: 'product-recommendations',
    event_type: 'recommendation/request',
    execution_reference: $execution.id,
    error_message: saved ? null : 'Reply sent but not saved: ' + reason,
    details: {
      request_id: v.req.request_id,
      request_row_id: s.request_row_id,
      result: 'no_match',
      unsupported: c.prefs?.unsupported === true,
      extraction: c.extraction,
      problems: c.problems,
      saved,
      is_simulated: true,          // mock store: products come from the simulated catalogue
    },
    event_row_id: null,
    event_status: null,
    status_code: 200,
    body,
  },
}];
