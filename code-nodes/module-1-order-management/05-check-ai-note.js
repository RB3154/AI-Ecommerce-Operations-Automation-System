// Check AI note (or fallback): the AI's text is never trusted blindly.
// If it is missing, too short/long, or mentions numbers, money, links or promises,
// we use a safe pre-written note instead.
// Input comes from "AI (Groq): write personal note" ({ text } or { error }),
// or, when AI is turned off (AI_PROVIDER=none), straight from the "AI turned on?" false output.

const ai = $input.first().json;
const c = $('Classify order').first().json;
const provider = String($env.AI_PROVIDER || 'groq').trim().toLowerCase();

const text = String(ai.text ?? '').trim();

const problems = [];
if (provider !== 'groq') {
  problems.push(`AI disabled (AI_PROVIDER=${provider})`);
} else if (ai.error) {
  problems.push(`AI call failed: ${ai.error.message || ai.error}`);
} else {
  if (text.length < 40) problems.push('too short');
  if (text.length > 600) problems.push('too long');
  // Product titles may legitimately contain digits ("3-pack"), so remove them before the digit check.
  let scrubbed = text;
  for (const t of c.item_titles) scrubbed = scrubbed.split(t).join('');
  if (/\d/.test(scrubbed)) problems.push('contains digits');
  if (/[₹$€£]|\b(rs|inr|usd|rupees?)\b/i.test(text)) problems.push('mentions money');
  if (/https?:|www\.|<|>/i.test(text)) problems.push('contains a link or markup');
  if (/\b(refund|discount|coupon|voucher|free|guarantee|promise)/i.test(text)) problems.push('makes an offer or promise');
}

const fallback = c.order_class === 'awaiting_payment'
  ? `Thank you for shopping with ${c.store_name}! We have received your order and will start preparing it as soon as your payment is confirmed.`
  : `Thank you for shopping with ${c.store_name}! We have received your order and our team is getting it ready. We will email you again as soon as it ships.`;

const usedAi = problems.length === 0;
return [{
  json: {
    personal_note: usedAi ? text : fallback,
    ai_status: usedAi ? 'generated'
      : (provider !== 'groq' ? 'fallback_ai_disabled'
      : (ai.error ? 'fallback_ai_error' : 'fallback_failed_validation')),
    ai_provider: provider,
    ai_problems: problems,
  },
}];
