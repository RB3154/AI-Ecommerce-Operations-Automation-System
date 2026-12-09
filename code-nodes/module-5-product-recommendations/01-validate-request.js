// Module 5 · Product Recommendations
// n8n node: "Validate request" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Checks the recommendation request BEFORE anything is stored, and turns it into one clean "req" object.
// Input:  the Webhook item { headers, params, query, body }.
//         Body: request_id, session_id, message (required); customer_email, category, budget_max (optional).
// Output: { ok, errors, req }  ok = no errors. Later nodes read req (never the raw body).
// customer_email '' = guest. The email is what the history lookup uses, so the AI never picks whose orders are read.
// category / budget_max are form fields: when present they win over what the AI reads from the message.

const MAX_MESSAGE = 1000;      // characters, after trimming
const MAX_ID = 200;            // request_id / session_id: stored in a column
const MAX_CATEGORY = 50;       // checked against the real category list later ("Clean preferences")
const MAX_BUDGET = 10000000;   // ₹1 crore: anything above is a typo, not a budget

const raw = $input.first().json.body;
const b = raw && typeof raw === 'object' ? raw : {};
const text = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const errors = [];

const request_id = text(b.request_id);
const session_id = text(b.session_id);
for (const [name, value] of [['request_id', request_id], ['session_id', session_id]]) {
  if (!value) errors.push(`${name} is required`);
  else if (value.length > MAX_ID) errors.push(`${name} is too long (max ${MAX_ID})`);
}

const message = text(b.message);
if (!message) errors.push('message is required');
else if (message.length > MAX_MESSAGE) errors.push(`message is too long (max ${MAX_MESSAGE})`);

const customer_email = text(b.customer_email).toLowerCase();
if (customer_email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer_email) || customer_email.length > 254)) {
  errors.push('customer_email is not a valid email');
}

let category = text(b.category) || null;
if (category && category.length > MAX_CATEGORY) errors.push(`category is too long (max ${MAX_CATEGORY})`);

let budget_max = null;
if (text(b.budget_max) !== '') {
  const n = Number(text(b.budget_max));
  if (!Number.isFinite(n) || n < 1 || n > MAX_BUDGET) errors.push(`budget_max must be a number between 1 and ${MAX_BUDGET}`);
  else budget_max = n;
}

return [{
  json: {
    ok: errors.length === 0,
    errors,
    req: { request_id, session_id, customer_email, message, form: { category, budget_max } },
  },
}];
