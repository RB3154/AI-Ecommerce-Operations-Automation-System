// Log entry: invalid payload. Runs after "Respond 400 Bad Request".
const v = $('Validate inventory update').first().json;
const g = v.guard || {};

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    execution_status: 'failed',
    execution_reference: $execution.id,
    error_message: 'Invalid payload: ' + v.errors.join('; '),
    details: { errors: v.errors, webhook_id: g.webhook_id, inventory_item_id: g.body?.inventory_item_id ?? null },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
  },
}];
