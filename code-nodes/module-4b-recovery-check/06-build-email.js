// Module 4b · Recovery check, Stage 4
// n8n node: "Build email" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Input: the items from "Check opening". Builds the plain-text reminder ONLY from stored data and code:
//   subject (fixed per reminder), the checked opening, every item with quantity and line price, the total
//   (cart_value, computed by 4a), the checkout link, the signature. No discount, no stop line (decided by the user).
// Output: the same fields + { to, subject, text } for "Send email" and "Record result".

const SUBJECTS = { 1: 'You left something in your cart', 2: 'Your cart is still waiting' };

function rupees(n) {
  const num = Number(n);
  const whole = Number.isInteger(Math.round(num * 100) / 100);
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}

return $input.all().map(({ json }) => {
  const lines = (Array.isArray(json.line_items) ? json.line_items : [])
    .map((l) => `- ${String(l.title)} × ${l.quantity}: ${rupees(Math.round(l.quantity * l.price * 100) / 100)}`);
  const text = [
    json.opening,
    '',
    'Your cart:',
    ...lines,
    `Total: ${rupees(json.cart_value)}`,
    ...(json.recovery_url ? ['', `Return to your cart: ${json.recovery_url}`] : []),
    '',
    'Stride & Sound support',
  ].join('\n');
  return { json: { ...json, to: json.email, subject: SUBJECTS[json.attempt_number] || SUBJECTS[1], text } };
});
