// Ending: DB failure. Runs on the Error output of "Save customer + order". → "Reply" (500) → SUB · Finish run
// (error: Slack alert first, then log). The order could NOT be saved; Shopify will retry, and the retry is
// allowed through because the delivery is marked failed.
const e = $input.first().json;                    // the error item from "Save customer + order"
const v = $('Validate & normalise order').first().json;
const g = v.guard || {};
const webhookId = g.webhook_id ?? g.headers?.['x-shopify-webhook-id'] ?? null;
// n8n hands errors over in different shapes: {message}, {error: "msg"} or {message, error: {description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: 'Database insert failed: ' + reason,
    details: { shopify_order_id: v.order.shopify_order_id, order_number: v.order.order_number, webhook_id: webhookId },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
    status_code: 500,
    body: { status: 'error', reason: 'Order could not be stored; please retry' },
  },
}];
