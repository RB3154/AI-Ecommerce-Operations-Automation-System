// Module 2b · AI Customer Support
// n8n node: "Decide route" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// The decision-maker. The AI only FILLED IN A FORM ("Classify message"); this code decides what happens:
// escalate to a person, or let the assistant answer.
// Input: { output: {intent, confidence, order_number, wants_human, upset, needs_business_decision} } from the
//        classifier, or an { error } item if it failed, or the customer-context row when the AI is switched off.
// Output: { route: 'answer'|'escalate', reason: string|null, form: the checked form or null }

const MIN_CONFIDENCE = 0.6;
const INTENTS = ['order_inquiry', 'product_inquiry', 'return_inquiry', 'refund_inquiry', 'shipping_inquiry',
  'general_inquiry', 'complaint'];

const escalate = (reason, form = null) => [{ json: { route: 'escalate', reason, form } }];

if (String($env.AI_PROVIDER || '').toLowerCase() === 'none') return escalate('ai_disabled');

// Check the form. Anything malformed is treated like a failed classifier: a person takes over.
const raw = $input.first().json.output;
if (!raw || typeof raw !== 'object') return escalate('ai_unavailable');
const confidence = Number(raw.confidence);
if (!INTENTS.includes(raw.intent) || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
  return escalate('ai_unavailable');
}
const digits = String(raw.order_number ?? '').replace(/^#/, '').trim();
const form = {
  intent: raw.intent,
  confidence,
  order_number: /^\d{1,12}$/.test(digits) ? digits : null,
  wants_human: raw.wants_human === true,
  upset: raw.upset === true,
  needs_business_decision: raw.needs_business_decision === true,
};

// Fixed order: the first reason that applies wins.
if (form.wants_human) return escalate('human_requested', form);
if (form.upset) return escalate('customer_upset', form);
if (form.intent === 'complaint') return escalate('complaint', form);
if (form.needs_business_decision) return escalate('business_decision', form);
if (form.confidence < MIN_CONFIDENCE) return escalate('low_confidence', form);

return [{ json: { route: 'answer', reason: null, form } }];
