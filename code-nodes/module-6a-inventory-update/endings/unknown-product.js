// Ending: unknown product. Runs on the false output of "Product found?". → "Reply" (200) → SUB · Finish run.
// outcome rejected = logged failed, no Slack alert (a retry can't help, and it isn't our system breaking).
// No product in our database has this inventory_item_id (e.g. a product created in Shopify that we
// have not imported yet). Nothing was stored. We still answer 200 and mark the event completed,
// because a Shopify retry would fail in exactly the same way.
const v = $('Validate inventory update').first().json;
const g = v.guard || {};
const saved = $input.first().json;               // the "Save stock level" row: product_found false

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    outcome: 'rejected',
    execution_reference: $execution.id,
    error_message: `Unknown inventory item ${v.update.inventory_item_id}: no product has this shopify_inventory_item_id`,
    details: { reason: 'unknown_product', inventory_item_id: v.update.inventory_item_id, available: v.update.available, webhook_id: g.webhook_id },
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
    status_code: 200,
    body: { status: 'unknown_product', inventory_item_id: saved.inventory_item_id },
  },
}];
