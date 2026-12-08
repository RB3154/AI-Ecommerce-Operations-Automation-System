// Module 2b · AI Customer Support
// n8n node: "Validate message" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Checks the chat message BEFORE anything is stored, and turns it into one clean "msg" object.
// Input:  the Webhook item { headers, params, query, body }. Body: message_id, session_id, customer_email, message, channel.
// Output: { ok, errors, msg }  ok = no errors. Later nodes read msg (never the raw body).
// The customer email from here is what the order tool searches with, so the AI can never pick whose orders to read.

const MAX_MESSAGE = 1000;      // characters, after trimming
const MAX_ID = 200;            // message_id / session_id: stored in a column and shown in Slack

const b = $input.first().json.body || {};
const text = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const errors = [];

const message_id = text(b.message_id);
const session_id = text(b.session_id);
for (const [name, value] of [['message_id', message_id], ['session_id', session_id]]) {
  if (!value) errors.push(`${name} is required`);
  else if (value.length > MAX_ID) errors.push(`${name} is too long (max ${MAX_ID})`);
}

const customer_email = text(b.customer_email).toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email) || customer_email.length > 254) {
  errors.push('customer_email is not a valid email');
}

const message = text(b.message);
if (!message) errors.push('message is required');
else if (message.length > MAX_MESSAGE) errors.push(`message is too long (max ${MAX_MESSAGE})`);

return [{
  json: {
    ok: errors.length === 0,
    errors,
    msg: { message_id, session_id, customer_email, message, channel: 'webhook' },   // only channel this module serves
  },
}];
