// Ending: already decided. Runs on the false output of "Recorded?" (the link was already used, expired, or the
// request was decided by someone else) or of "Started?" (the refund had already started). Nothing changes.
// → "Respond" (409, text/html) → SUB · Finish run (skipped).
const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
const rec = $('Record decision').first().json;
return [{
  json: {
    outcome: 'skipped',
    workflow_name: 'refund-decision',
    event_type: 'refund/decision',
    execution_reference: $execution.id,
    error_message: null,
    details: { request_row_id: rec.request_row_id ?? null, recorded: rec.recorded === true },
    event_row_id: null,
    event_status: null,
    status_code: 409,
    body: page('This request was already decided.', '<p>Nothing was changed.</p>'),
  },
}];
