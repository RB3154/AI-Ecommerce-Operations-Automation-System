// Ending: rejected. Runs on the "rejected" output of "Route by verdict". → "Reply" (401) → SUB · Finish run (no alert).
// The signature check failed: not from our Shopify store, or the body was altered. Nothing was stored.
const g = $('Guard: verify + de-duplicate').first().json;

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    outcome: 'rejected',
    execution_reference: $execution.id,
    error_message: 'Webhook rejected: ' + g.reason,
    details: { reason: 'invalid_signature', shop_domain: g.shop_domain, webhook_id: g.webhook_id },
    event_row_id: null,      // a rejected webhook is never recorded in processed_events
    event_status: null,
    status_code: 401,
    body: { status: 'rejected', reason: g.reason },
  },
}];
