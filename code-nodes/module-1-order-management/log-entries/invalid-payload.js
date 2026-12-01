// Log entry: invalid payload. Runs after "Respond 400 Bad Request".
// Builds the row for SUB · Log Automation Event. No AI, just facts from the validator.
const v = $('Validate & normalise order').first().json;
const g = v.guard || {};
const webhookId = g.webhook_id ?? g.headers?.['x-shopify-webhook-id'] ?? null;

return [{
  json: {
    workflow_name: 'order-management',
    event_type: 'orders/create',
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: 'Invalid payload: ' + v.errors.join('; '),
    details: { errors: v.errors, webhook_id: webhookId, shopify_order_id: g.body?.id ?? null },
    event_row_id: g.event_row_id ?? null,   // filled in once the guard exists (Stage 7c)
    event_status: 'failed',
  },
}];
