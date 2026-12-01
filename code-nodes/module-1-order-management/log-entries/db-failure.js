// Log entry: DB failure. Runs after "Respond 500 (retry later)".
// The order could NOT be saved; Shopify will retry, and the retry is allowed through because the event is marked failed.
const v = $('Validate & normalise order').first().json;
const g = v.guard || {};
const saved = $('Save customer + order').first().json;
const webhookId = g.webhook_id ?? g.headers?.['x-shopify-webhook-id'] ?? null;
// The Postgres node's error output puts the short reason in "message" (e.g. "numeric field overflow")
// and the longer explanation in error.description.
const reason = [saved.message, saved.error?.description].filter(Boolean).join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: 'Database insert failed: ' + reason,
    details: { shopify_order_id: v.order.shopify_order_id, order_number: v.order.order_number, webhook_id: webhookId },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
  },
}];
