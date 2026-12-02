// Module 6b · Daily Inventory Report, Stage 2
// n8n node: "Check AI summary (or fallback)" (Code node, Mode: Run Once for All Items)
// Input: "AI (Groq): write summary" ({ text } or { error }),
//        or, when AI is turned off (AI_PROVIDER=none), straight from the false output of "AI turned on?".
//
// The AI's words are never trusted blindly. If the text is missing, too short or long, contains digits
// (numbers must come from SQL), money, links or markup, we use a plain summary written by code instead.

const ai = $input.first().json;
const f = $('Build report facts').first().json;
const r = f.report;
const provider = String($env.AI_PROVIDER || 'groq').trim().toLowerCase();
const text = String(ai.text ?? '').trim();

const problems = [];
if (provider !== 'groq') {
  problems.push(`AI disabled (AI_PROVIDER=${provider})`);
} else if (ai.error) {
  problems.push(`AI call failed: ${ai.error.message || ai.error}`);
} else {
  if (text.length < 40) problems.push('too short');
  if (text.length > 800) problems.push('too long');
  // Product names may contain digits ("Insulated Water Bottle 1L"), so remove them before the digit check.
  let scrubbed = text;
  for (const t of f.titles) scrubbed = scrubbed.split(t).join('');
  scrubbed = scrubbed.replace(/\b(last |past )?(twenty[- ]four|24)[- ]hours?\b/gi, '');   // a time period, not a quantity
  if (/\d/.test(scrubbed)) problems.push('contains digits');
  // Numbers written as words count too ("forty", "three products"). "one" is allowed ("no one", "one of").
  if (/\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|half)\b/i.test(scrubbed)) problems.push('contains a number written in words');
  // Every out-of-stock product must be named, so the most urgent problem is never left out.
  const missing = r.out_of_stock.map((p) => p.title).filter((t) => !text.toLowerCase().includes(t.toLowerCase()));
  if (missing.length) problems.push(`does not mention out-of-stock: ${missing.join(', ')}`);
  if (/[₹$€£]|\b(rs|inr|usd|rupees?)\b/i.test(text)) problems.push('mentions money');
  if (/https?:|www\.|<|>|\*|#/i.test(text)) problems.push('contains a link or markup');
}

const join = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const names = (a) => join(a.map((p) => p.title));
const parts = [];
if (r.out_of_stock.length) parts.push(`Restock first: ${names(r.out_of_stock)} ${r.out_of_stock.length === 1 ? 'is' : 'are'} out of stock.`);
if (r.low_stock.length) parts.push(`Running low: ${names(r.low_stock)}.`);
if (r.watch.length) parts.push(`Selling fast enough to run out soon: ${names(r.watch)}.`);
if (!parts.length) parts.push('All products are above their low-stock thresholds, so no action is needed today.');
const fallback = parts.join(' ');

const usedAi = problems.length === 0;
return [{
  json: {
    summary: usedAi ? text : fallback,
    ai_status: usedAi ? 'generated'
      : (provider !== 'groq' ? 'fallback_ai_disabled' : (ai.error ? 'fallback_ai_error' : 'fallback_failed_validation')),
    ai_problems: problems,
  },
}];
