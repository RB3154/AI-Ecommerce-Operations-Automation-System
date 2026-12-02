// Log entry: unknown product. Runs after "Respond 200 (unknown product)".
// No product in our database has this inventory_item_id (e.g. a product created in Shopify that we
// have not imported yet). Nothing was stored. We still answer 200 and mark the event completed,
// because a Shopify retry would fail in exactly the same way.
const v = $('Validate inventory update').first().json;
const g = v.guard || {};

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: `Unknown inventory item ${v.update.inventory_item_id}: no product has this shopify_inventory_item_id`,
    details: { reason: 'unknown_product', inventory_item_id: v.update.inventory_item_id, available: v.update.available, webhook_id: g.webhook_id },
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
  },
}];
