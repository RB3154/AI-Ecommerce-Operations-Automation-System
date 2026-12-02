// Log entry: DB failure. Runs after "Respond 500 (retry later)".
// The stock level could NOT be saved; Shopify will retry, and the retry is let through because the event is marked failed.
const v = $('Validate inventory update').first().json;
const g = v.guard || {};
const saved = $('Save stock level').first().json;
const reason = [saved.message, saved.error?.description].filter(Boolean).join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: 'Database update failed: ' + reason,
    details: { inventory_item_id: v.update.inventory_item_id, available: v.update.available, webhook_id: g.webhook_id },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
  },
}];
