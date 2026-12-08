// Ending: DB failure. Runs on the Error output of "Save stock level". → "Reply" (500) → SUB · Finish run
// (error: Slack alert first, then log). The stock level could NOT be saved; Shopify will retry, and the retry
// is let through because the delivery is marked failed.
const e = $input.first().json;                    // the error item from "Save stock level"
const v = $('Validate inventory update').first().json;
const g = v.guard || {};
// n8n hands errors over in different shapes: {message}, {error: "msg"} or {message, error: {description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'inventory-update',
    event_type: 'inventory_levels/update',
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: 'Database update failed: ' + reason,
    details: { inventory_item_id: v.update.inventory_item_id, available: v.update.available, webhook_id: g.webhook_id },
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
    status_code: 500,
    body: { status: 'error', reason: 'Stock level could not be stored; please retry' },
  },
}];
