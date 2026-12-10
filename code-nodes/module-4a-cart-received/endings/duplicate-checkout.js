// Ending: duplicate checkout. Runs when "Save cart" returned save_result = duplicate. → "Reply" (200) → SUB · Finish run.
// A new delivery (new webhook id) for a checkout we already have. The saved cart is left exactly as it was,
// so a cart that was already reminded is never reset.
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
details.reason = 'checkout already saved';

return [{
  json: {
    workflow_name: 'cart-received',
    event_type: 'checkouts/create',
    outcome: 'skipped',
    execution_reference: $execution.id,
    error_message: null,
    details,
    event_row_id: g.event_row_id ?? null,
    event_status: 'completed',
    status_code: 200,
    body: { status: 'duplicate' },
  },
}];
