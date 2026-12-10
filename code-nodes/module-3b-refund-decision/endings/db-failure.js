// Ending: database failure. Runs on the Error output of "Find link" (page) or "Record decision" (decision).
// → "Respond" (500, text/html) → SUB · Finish run (error: Slack alert, then log).
const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
const reasonOf = (e) => { const err = typeof e.error === "string" ? { message: e.error } : (e.error || {}); return [...new Set([e.message, err.message, err.description].filter(Boolean))].join(": ") || "unknown error"; };
const ran = (name) => { try { return $(name).isExecuted === true; } catch { return false; } };
const isPost = ran('Validate decision');
return [{
  json: {
    outcome: 'error',
    workflow_name: 'refund-decision',
    event_type: isPost ? 'refund/decision' : 'refund/page',
    execution_reference: $execution.id,
    error_message: 'Refund decision database step failed: ' + reasonOf($input.first().json),
    details: {},
    event_row_id: null,
    event_status: null,
    status_code: 500,
    body: page('Something went wrong', '<p>Nothing was decided. Please try the link again in a minute.</p>'),
  },
}];
