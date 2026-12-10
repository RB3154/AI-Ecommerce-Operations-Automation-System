// Ending: live mode. Runs on the true output of "Live mode?" (APP_MODE is not mock): real Shopify refunds are
// not built yet, so nothing is faked. The decision stays recorded; refund_status stays not_started.
// → "Respond" (501, text/html) → SUB · Finish run (error: Slack alert, then log).
const escapeHtml = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1f2328}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
const rec = $('Record decision').first().json;
return [{
  json: {
    outcome: 'error',
    workflow_name: 'refund-decision',
    event_type: 'refund/decision',
    execution_reference: $execution.id,
    error_message: 'Approved refund not run: live refunds are not built yet (APP_MODE is not mock)',
    details: { request_row_id: rec.request_row_id, request_reference: rec.request_reference, decision: rec.decision },
    event_row_id: null,
    event_status: null,
    status_code: 501,
    body: page('Live refunds are not built yet.', '<p>The decision was saved. No refund was made.</p>'),
  },
}];
