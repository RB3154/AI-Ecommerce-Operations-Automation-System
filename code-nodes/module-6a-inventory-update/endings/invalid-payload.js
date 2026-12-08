// Ending: invalid payload. Runs on the false output of "Payload valid?". → "Reply" (400) → SUB · Finish run (no alert).
// The delivery is marked failed.
const v = $('Validate inventory update').first().json;
const g = v.guard || {};

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    outcome: 'rejected',
    execution_reference: $execution.id,
    error_message: 'Invalid payload: ' + v.errors.join('; '),
    details: { errors: v.errors, webhook_id: g.webhook_id, inventory_item_id: g.body?.inventory_item_id ?? null },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
    status_code: 400,
    body: { status: 'invalid_payload', errors: v.errors },
  },
}];
