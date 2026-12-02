// Log entry: duplicate webhook. Runs after "Respond 200 (duplicate)".
// Shopify re-sent a delivery we already received (same X-Shopify-Webhook-Id). Nothing was done twice.
const g = $('Guard: verify + de-duplicate').first().json;

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    execution_status: 'skipped_duplicate',
    execution_reference: $execution.id,
    error_message: null,
    details: { reason: g.reason, webhook_id: g.webhook_id, inventory_item_id: g.body?.inventory_item_id ?? null },
    event_row_id: null,      // leave the original event's status as it is
    event_status: null,
  },
}];
