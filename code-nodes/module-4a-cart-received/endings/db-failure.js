// Ending: DB failure. Runs on the Error output of "Save cart". → "Reply" (500) → SUB · Finish run
// (error: Slack alert first, then log). The cart could NOT be saved; Shopify will retry, and the retry is
// let through because the delivery is marked failed.
const e = $input.first().json;                    // the error item from "Save cart"
const v = $('Validate checkout').first().json;
const g = v.guard || {};
const s = null;
// n8n hands errors over in different shapes: {message}, {error: "msg"} or {message, error: {description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';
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
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: 'Saving the cart failed: ' + reason,
    details,
    event_row_id: g.event_row_id ?? null,
    event_status: 'failed',
    status_code: 500,
    body: { status: 'error', reason: 'Cart could not be stored; please retry' },
  },
}];
