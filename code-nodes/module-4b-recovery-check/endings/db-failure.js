// Ending: DB failure. Runs on the Error output of "Close finished carts" or "Find due carts".
// → SUB · Finish run (error: Slack alert first, then log). No email was sent in this run; the next check
// (6 hours later) tries again.
const e = $input.first().json;
// n8n hands errors over in different shapes: {message}, {error: "msg"} or {message, error: {description}}.
const err = typeof e.error === 'string' ? { message: e.error } : (e.error || {});
const reason = [...new Set([e.message, err.message, err.description].filter(Boolean))].join(': ') || 'unknown error';

return [{
  json: {
    workflow_name: 'cart-recovery',
    event_type: 'abandoned_cart/check',
    outcome: 'error',
    execution_reference: $execution.id,
    error_message: 'Cart recovery database step failed: ' + reason,
    details: { is_simulated: ($env.APP_MODE || 'mock') !== 'live' },
    event_row_id: null,
    event_status: null,
    status_code: null,
    body: null,
  },
}];
