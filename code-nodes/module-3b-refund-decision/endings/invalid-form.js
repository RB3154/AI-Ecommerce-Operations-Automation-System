// Ending: invalid form. Runs on the false output of "Form ok?": nothing is recorded.
// → "Respond" (400, text/html: the errors, escaped) → SUB · Finish run (rejected).
const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
const v = $('Validate decision').first().json;
return [{
  json: {
    outcome: 'rejected',
    workflow_name: 'refund-decision',
    event_type: 'refund/decision',
    execution_reference: $execution.id,
    error_message: 'Invalid decision form: ' + v.errors.join('; '),
    details: { errors: v.errors },
    event_row_id: null,
    event_status: null,
    status_code: 400,
    body: page('Please check the form', '<ul>' + v.errors.map((e) => '<li>' + escapeHtml(e) + '</li>').join('') + '</ul><p>Go back and try again.</p>'),
  },
}];
