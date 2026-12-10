// Ending: rejected. Runs on the "rejected" output of "Route by verdict". → "Reply" (401) → SUB · Finish run (no alert).
// The signature check failed: not from our Shopify store, or the body was altered. Nothing was stored.
const g = $('Guard: verify + de-duplicate').first().json;

return [{
  json: {
    workflow_name: 'cart-received',
    event_type: 'checkouts/create',
    outcome: 'rejected',
    execution_reference: $execution.id,
    error_message: 'Webhook rejected: ' + g.reason,
    details: { reason: 'invalid_signature', shop_domain: g.shop_domain ?? null, webhook_id: g.webhook_id ?? null },
    event_row_id: null,      // a rejected webhook is never recorded in processed_events
    event_status: null,
    status_code: 401,
    body: { status: 'rejected', reason: g.reason },
  },
}];
