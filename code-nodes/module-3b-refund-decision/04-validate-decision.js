// Module 3b · Refund decision
// n8n node: "Validate decision" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Needs NODE_FUNCTION_ALLOW_BUILTIN=crypto (set in docker-compose.yml).
//
// Checks the submitted confirm form BEFORE anything is recorded.
// Input:  the POST Webhook item; body (form fields): token, action, name, reason.
// Output: { ok, errors, decision: 'approved'|'rejected', decided_by, notes, token_hash }
// The amount is NOT a form field: Record decision copies it from the stored request.

const crypto = require('crypto');
const MAX_NAME = 100;
const MAX_REASON = 500;

const raw = $input.first().json.body;
const b = raw && typeof raw === 'object' ? raw : {};
const text = (v) => (typeof v === 'string' ? v : '').trim();
const errors = [];

const token = text(b.token);
const action = text(b.action);
const linkOk = /^[A-Za-z0-9_-]{43}$/.test(token) && ['approve', 'reject'].includes(action);
if (!linkOk) errors.push('This link is not valid');

const decided_by = text(b.name).replace(/\s+/g, ' ');
const notes = text(b.reason);
if (linkOk) {
  if (!decided_by) errors.push('Your name is required');
  else if (decided_by.length > MAX_NAME) errors.push(`Your name is too long (max ${MAX_NAME})`);
  if (action === 'reject' && !notes) errors.push('A reason for the customer is required when rejecting');
  else if (notes.length > MAX_REASON) errors.push(`The reason is too long (max ${MAX_REASON})`);
}

return [{
  json: {
    ok: errors.length === 0,
    errors,
    decision: action === 'reject' ? 'rejected' : 'approved',
    decided_by,
    notes,
    token_hash: linkOk ? crypto.createHash('sha256').update(token).digest('hex') : '',
  },
}];
