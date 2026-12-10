// Module 4b · Recovery check, Stage 4
// n8n node: "Check opening" (Code node, Mode: Run Once for All Items, Language: JavaScript)
// Input: each claimed cart (from "Claim reminder") joined by position with the AI's answer ("Join cart + AI", Merge):
//   { ...cart, output: { opening } }  the AI answered
//   { ...cart, error }                the AI failed (Groq node On Error = Continue)
//   { ...cart }                       AI turned off (the AI step was skipped)
//
// The AI may only write a short, warm opening. Code keeps it ONLY if it is safe; otherwise the fixed template
// for that reminder is used. The AI can never put a price, a link, a discount or pressure in the email:
//   - 1 to 400 characters, no digits at all (so no price, quantity or date), no link, no @
//   - none of the discount / pushy words below
// Output: the cart fields + { opening, writer: 'ai' | 'template', ai: 'ok' | 'rejected' | 'failed' | 'off', problems }

const MAX_LEN = 400;
const RULES = [
  ['digit', /\d/],
  ['price sign', /₹|\bINR\b|\bRs\.?\s/i],
  ['link', /https?:|www\.|\.(com|in|net|org|shop|store)\b/i],
  ['email', /@/],
  ['%', /%|per ?cent/i],
  ['discount', /\bdiscount/i],
  ['coupon', /\bcoupons?\b/i],
  ['promo', /\bpromo/i],
  ['sale', /\bsales?\b/i],
  ['deal', /\bdeals?\b/i],
  ['free shipping', /\bfree (shipping|delivery)\b/i],
  ['hurry', /\bhurry/i],
  ['last chance', /\blast chance\b/i],
  ['limited time', /\blimited[- ](time|stock|offer)\b/i],
  ['expires', /\bexpir(es|ing|y)\b/i],
  ['act now', /\bact (now|fast)\b/i],
  ['today only', /\btoday only\b/i],
  ["don't miss", /\bdon['’]?t miss\b/i],
  ['urgent', /\burgent/i],
  ['countdown', /\bcount ?down\b/i],
  ['only … left', /\bonly\b[^.!?]{0,30}\bleft\b/i],
];

const aiOn = ($env.AI_PROVIDER || 'groq').trim().toLowerCase() === 'groq';

function template(item) {
  const name = item.first_name || 'there';
  return item.attempt_number === 2
    ? `Hi ${name}, just a gentle reminder that your cart is still saved. No rush, it's there if you'd like to come back to it.`
    : `Hi ${name}, it looks like you left a few things in your cart. They're saved for you whenever you're ready.`;
}

function problemsOf(text) {
  if (text.length === 0) return ['empty'];
  const found = [];
  if (text.length > MAX_LEN) found.push(`too long (${text.length} characters)`);
  for (const [name, re] of RULES) if (re.test(text)) found.push(name);
  return found;
}

return $input.all().map(({ json }) => {
  const { output, error, ...cart } = json;
  let ai; let problems = []; let opening = null;
  if (!aiOn && output === undefined && error === undefined) {
    ai = 'off';
  } else if (error !== undefined || output === undefined) {
    ai = 'failed';
    problems = [`AI failed: ${String(error && error.message ? error.message : error).slice(0, 200)}`];
  } else {
    // One paragraph, single spaces: a blank line would split it when reminder 2 reads it back.
    const text = output && typeof output === 'object' && typeof output.opening === 'string'
      ? output.opening.replace(/\s+/g, ' ').trim() : '';
    problems = problemsOf(text);
    if (problems.length === 0) { ai = 'ok'; opening = text; } else ai = 'rejected';
  }
  return {
    json: {
      ...cart,
      opening: opening ?? template(cart),
      writer: opening ? 'ai' : 'template',
      ai,
      problems,
    },
  };
});
