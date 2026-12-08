// Ending: duplicate order. Runs on the false output of "New order?". → "Reply" (200) → SUB · Finish run.
// Same Shopify order arrived again (with a new webhook ID). Nothing was stored twice.
const v = $('Validate & normalise order').first().json;
const g = v.guard || {};
const webhookId = g.webhook_id ?? g.headers?.['x-shopify-webhook-id'] ?? null;

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    outcome: 'skipped',
    execution_reference: $execution.id,
    error_message: null,
    details: {
      reason: 'Order already stored (same shopify_order_id, different webhook ID)',
      shopify_order_id: v.order.shopify_order_id,
      order_number: v.order.order_number,
      webhook_id: webhookId,
    },
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
    status_code: 200,
    body: { status: 'duplicate_order', order_number: v.order.order_number },
  },
}];
