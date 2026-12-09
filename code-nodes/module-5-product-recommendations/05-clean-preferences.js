// Module 5 · Product Recommendations
// n8n node: "Clean preferences" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// The gatekeeper between the AI and the rules. The AI only READ the request ("Extract preferences"); this code
// decides which of its answers may be used by the product filter:
// - category must be one of the real catalogue categories (from "Get customer context"), otherwise null
// - a budget the AI read is kept only if that number is written in the customer's message, so the AI (or a
//   trick message) can never invent or change a budget
// - form fields (category, budget_max) win over the AI
// - words are trimmed and capped: they are data for the next prompt, never instructions
// Input: { output: {...} } from the chain, or an { error } item if it failed, or (AI off) the item from the
//        false branch of "AI turned on?".
// Output: { prefs: { category, budget_max, budget_source, features, intended_use, other, wanted, unsupported },
//           extraction: 'ok'|'failed'|'off', problems: [] }

const MAX_FEATURES = 5;
const MAX_WORDS = 60;          // characters per feature / phrase

const req = $('Validate request').first().json.req;
const categories = $('Get customer context').first().json.catalog_categories || [];
const problems = [];

const aiOn = String($env.AI_PROVIDER || '').toLowerCase() === 'groq';
const raw = $input.first().json.output;
const extraction = !aiOn ? 'off' : (raw && typeof raw === 'object' ? 'ok' : 'failed');
const ai = extraction === 'ok' ? raw : {};

// Plain short text: whitespace (incl. line breaks) becomes one space, other control characters go, capped.
const words = (v) => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_WORDS);
  return s || null;
};
const realCategory = (v) => {
  const s = words(v);
  if (!s) return null;
  const hit = categories.find((c) => c.toLowerCase() === s.toLowerCase());
  if (!hit) problems.push(`unknown category: ${s}`);
  return hit || null;
};

// Every amount written in the message: "₹3,000" "3000rs" "Rs. 2,500" "2500.00" → 3000/3000/2500/2500, "3k" "1.5k" → 3000/1500
const amounts = [...String(req.message || '').matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k(?![a-z]))?/gi)]
  .map((m) => Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1))
  .filter((n) => Number.isFinite(n) && n > 0);

// Category: the form first, then the AI.
let category = req.form?.category ? realCategory(req.form.category) : null;
if (!category && extraction === 'ok' && ai.category) category = realCategory(ai.category);

// Budget: the form first, then the AI, but only an amount the customer actually wrote.
let budget_max = null;
let budget_source = null;
if (req.form?.budget_max) {
  budget_max = Number(req.form.budget_max);
  budget_source = 'form';
} else if (extraction === 'ok' && ai.budget_max !== null && ai.budget_max !== undefined) {
  const b = Number(ai.budget_max);
  if (Number.isFinite(b) && b > 0 && amounts.some((n) => Math.abs(n - b) < 0.005)) {
    budget_max = b;
    budget_source = 'message';
  } else if (Number.isFinite(b) && b > 0) {
    problems.push(`budget not in message: ${b}`);
  }
}

const features = Array.isArray(ai.features) ? ai.features.map(words).filter(Boolean).slice(0, MAX_FEATURES) : [];

return [{
  json: {
    prefs: {
      category,
      budget_max,
      budget_source,
      features,
      intended_use: words(ai.intended_use),
      other: words(ai.other),
      wanted: words(ai.wanted),
      // "We don't sell that" only when the AI says so AND no real category was found (form or AI).
      unsupported: ai.unsupported_request === true && category === null,
    },
    extraction,
    problems,
  },
}];
