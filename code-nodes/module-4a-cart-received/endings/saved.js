// Ending: saved. Runs after "Save cart" returned save_result = new. → "Reply" (200) → SUB · Finish run.
// The cart is stored as pending; Module 4b sends the reminders later. No email is sent here.
const v = $('Validate checkout').first().json;
const g = v.guard || {};
const s = $('Save cart').first().json;
// Log details: ids and counts only, never the email or the name.
const c = v.checkout || {};
const details = {
  checkout_id: c.checkout_id ?? null,
  cart_row_id: s ? s.cart_row_id ?? null : null,
  customer_found: s ? s.customer_found ?? null : null,
  accepts_marketing: c.accepts_marketing ?? null,
  line_count: Array.isArray(c.line_items) ? c.line_items.length : 0,
  cart_value: c.cart_value ?? null,
  webhook_id: g.webhook_id ?? null,
  is_simulated: c.is_simulated ?? true,
};

return [{
  json: {
    workflow_name: 'cart-received',
    event_type: 'checkouts/create',
    outcome: 'success',
    execution_reference: $execution.id,
    error_message: null,
    details,
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
    status_code: 200,
    body: { status: 'saved', simulated: details.is_simulated },
  },
}];
