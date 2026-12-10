// Ending: refund failed. Runs after "Mark refund failed": "Start refund" or "Save refund result" failed, or
// "Verified?" was false. The decision stays recorded; the customer is told nothing about a refund.
// → "Respond" (500, text/html) → SUB · Finish run (error: Slack alert, then log).
const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
const reasonOf = (e) => { const err = typeof e.error === "string" ? { message: e.error } : (e.error || {}); return [...new Set([e.message, err.message, err.description].filter(Boolean))].join(": ") || "unknown error"; };
const rec = $('Record decision').first().json;
const ran = (name) => { try { return $(name).isExecuted === true; } catch { return false; } };
const e = $input.first().json;
let reason = reasonOf(e);
if (reason === 'unknown error' && ran('Build messages') && $('Build messages').first().json.verified === false) reason = 'refund could not be verified';
return [{
  json: {
    outcome: 'error',
    workflow_name: 'refund-decision',
    event_type: 'refund/decision',
    execution_reference: $execution.id,
    error_message: 'Simulated refund failed after approval: ' + reason,
    details: { request_row_id: rec.request_row_id, request_reference: rec.request_reference, decision: rec.decision, is_simulated: true },
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: page('Refund failed', '<p>The decision was saved, but the simulated refund failed. The team has been alerted.</p>'),
  },
}];
