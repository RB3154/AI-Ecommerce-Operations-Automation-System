// Ending: duplicate webhook. Runs on the "duplicate" output of "Route by verdict". → "Reply" (200) → SUB · Finish run.
// Shopify re-sent a delivery we already received (same X-Shopify-Webhook-Id). Nothing was done twice.
const g = $('Guard: verify + de-duplicate').first().json;
const id = g.body && g.body.id !== undefined ? String(g.body.id) : null;

return [{
  json: {
    workflow_name: 'cart-received',
    event_type: 'checkouts/create',
    outcome: 'skipped',
    execution_reference: $execution.id,
    error_message: null,
    details: { reason: g.reason, webhook_id: g.webhook_id, checkout_id: id },
    event_row_id: null,      // leave the original delivery's status as it is
    event_status: null,
    status_code: 200,
    body: { status: 'duplicate' },
  },
}];
