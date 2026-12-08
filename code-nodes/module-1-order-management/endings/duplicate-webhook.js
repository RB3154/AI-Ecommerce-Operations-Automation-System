// Ending: duplicate webhook. Runs on the "duplicate" output of "Route by verdict". → "Reply" (200) → SUB · Finish run.
// Shopify re-sent a delivery we already received (same X-Shopify-Webhook-Id). Nothing was done twice.
const g = $('Guard: verify + de-duplicate').first().json;

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    outcome: 'skipped',
    execution_reference: $execution.id,
    error_message: null,
    details: { reason: g.reason, webhook_id: g.webhook_id, shopify_order_id: g.body?.id ?? null },
    event_row_id: null,      // leave the original event's status as it is
    event_status: null,
    status_code: 200,
    body: { status: 'duplicate', reason: g.reason },
  },
}];
