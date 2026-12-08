// Ending: invalid payload. Runs on the false output of "Payload valid?". → "Reply" (400) → SUB · Finish run (no alert).
// No AI, just facts from the validator. The delivery is marked failed.
const v = $('Validate & normalise order').first().json;
const g = v.guard || {};
const webhookId = g.webhook_id ?? g.headers?.['x-shopify-webhook-id'] ?? null;

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    outcome: 'rejected',
    execution_reference: $execution.id,
    error_message: 'Invalid payload: ' + v.errors.join('; '),
    details: { errors: v.errors, webhook_id: webhookId, shopify_order_id: g.body?.id ?? null },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
    status_code: 400,
    body: { status: 'invalid_payload', errors: v.errors },
  },
}];
