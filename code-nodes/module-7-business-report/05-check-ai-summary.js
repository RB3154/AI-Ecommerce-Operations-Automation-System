// Module 7 · Business Report, Stage 2
// n8n node: "Check AI summary (or fallback)" (Code node, Mode: Run Once for All Items)
// Input: "AI (Groq): write summary" ({ text } or { error }),
//        or, when AI is turned off (AI_PROVIDER=none), straight from the false output of "AI turned on?".
//
// The AI's words are never trusted blindly. The text is replaced by a plain summary written by code if it:
//   - is missing, too short or too long
//   - contains digits or numbers in words (every number must come from SQL), money, links or markup
//   - leaves out an out-of-stock product
//   - describes a trend in the wrong direction ("sales rose" when the facts say sales went down)

const ai = $input.first().json;
const f = $('Build report facts').first().json;
const m = f.metrics;
const provider = String($env.AI_PROVIDER || 'groq').trim().toLowerCase();
const text = String(ai.text ?? '').trim();
const unit = f.period.report_type === 'weekly' ? 'week' : 'day';

// ---- Direction check -------------------------------------------------------------------------
// Split into clauses ("Sales fell, but orders rose" = two clauses), then give each trend word to
// the nearest metric mentioned before it in the same clause (or after it, if none came before).
const METRICS = {
  aov: /average order value/gi,
  orders: /\borders?\b(?!\s+value)/gi,
  sales: /\bsales\b/gi,
  returns: /\breturn(s| requests?)\b/gi,
  refund_amount: /\brefunds?\b/gi,
  carts: /\babandoned (checkouts?|carts?)\b/gi,
  support: /\bsupport (questions?|requests?|chats?)\b/gi,
};
const UP = /\b(increase|increased|increasing|rose|risen|rising|grew|grown|growing|climbed|higher|jumped|improved)\b|\b(went|goes|go|gone|is|are|was|were)\s+up\b/gi;
const DOWN = /\b(decrease|decreased|decreasing|fell|fallen|falling|dropped|declined|dipped|slipped|lower|went down)\b|\b(goes|go|gone|is|are|was|were)\s+down\b/gi;
const CLAUSE = /[.;,!?]|\b(?:but|while|whereas|although|though|yet|however)\b/i;

function directionProblems(t) {
  const found = [];   // [metric, 'up'|'down']
  for (const clause of t.split(CLAUSE).filter(Boolean)) {
    const mentions = [];
    for (const [k, re] of Object.entries(METRICS)) {
      if (!f.changes[k]) continue;
      for (const x of clause.matchAll(re)) mentions.push({ k, at: x.index });
    }
    if (!mentions.length) continue;
    const words = [...clause.matchAll(UP)].map((x) => ({ dir: 'up', at: x.index }))
      .concat([...clause.matchAll(DOWN)].map((x) => ({ dir: 'down', at: x.index })));
    for (const w of words) {
      const before = mentions.filter((x) => x.at < w.at).sort((a, b) => b.at - a.at)[0];
      const after = mentions.filter((x) => x.at > w.at).sort((a, b) => a.at - b.at)[0];
      const owner = before || after;
      if (owner) found.push([owner.k, w.dir]);
    }
  }
  const out = new Set();
  for (const [k, dir] of found) {
    const fact = f.changes[k].direction;
    // 'new' means none in the previous period and some now, so "went up" is true for it.
    const ok = fact === dir || (fact === 'new' && dir === 'up');
    if (!ok) out.add(`wrong direction for ${k}: says ${dir}, facts say ${fact}`);
  }
  return [...out];
}

// ---- Validate --------------------------------------------------------------------------------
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
  for (const t of f.attention_titles) scrubbed = scrubbed.split(t).join('');
  scrubbed = scrubbed.replace(/\b(last |past )?(twenty[- ]four|24)[- ]hours?\b/gi, '');   // a time period, not a quantity
  if (/\d/.test(scrubbed)) problems.push('contains digits');
  // Numbers written as words count too ("forty", "three products"). "one" is allowed ("no one", "one of").
  if (/\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|crore|dozen|half|percent)\b/i.test(scrubbed)) problems.push('contains a number written in words');
  // Every out-of-stock product must be named, so the most urgent problem is never left out.
  const missing = m.inventory.out_of_stock.map((p) => p.title).filter((t) => !text.toLowerCase().includes(t.toLowerCase()));
  if (missing.length) problems.push(`does not mention out-of-stock: ${missing.join(', ')}`);
  if (/[₹$€£%]|\b(rs|inr|usd|rupees?)\b/i.test(text)) problems.push('mentions money or a percentage');
  if (/https?:|www\.|<|>|\*|#/i.test(text)) problems.push('contains a link or markup');
  problems.push(...directionProblems(text));
}

// ---- Fallback, written by code (words only) --------------------------------------------------
const join = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const names = (a) => join(a.map((p) => p.title));
const trend = (label, k) => {
  const d = f.changes[k].direction;
  if (d === 'up') return `${label} were higher than the previous ${unit}.`;
  if (d === 'down') return `${label} were lower than the previous ${unit}.`;
  if (d === 'same') return `${label} were the same as the previous ${unit}.`;
  return `There were ${label.toLowerCase()} this ${unit}, after none in the previous ${unit}.`;
};
const parts = m.current.orders === 0
  ? [`There were no orders this ${unit}.`]
  : [trend('Sales', 'sales'), trend('Orders', 'orders')];
const attention = [];
const oos = m.inventory.out_of_stock;
if (oos.length) attention.push(`Restock first: ${names(oos)} ${oos.length === 1 ? 'is' : 'are'} out of stock.`);
if (m.inventory.low_stock.length) attention.push(`Running low: ${names(m.inventory.low_stock)}.`);
if (m.current.carts_recoverable) attention.push('Some abandoned checkouts can still be recovered.');
if (m.current.escalated) attention.push('Some support questions were escalated to a person.');
if (m.data_quality.orders_without_customer || m.data_quality.refunds_without_amount) {
  attention.push('Some records are incomplete (orders without a customer or refunds without an amount), so please check them.');
}
if (!attention.length) attention.push('Nothing else needs attention.');
const fallback = [...parts, ...attention].join(' ');

const usedAi = problems.length === 0;
return [{
  json: {
    summary: usedAi ? text : fallback,
    ai_status: usedAi ? 'generated'
      : (provider !== 'groq' ? 'fallback_ai_disabled' : (ai.error ? 'fallback_ai_error' : 'fallback_failed_validation')),
    ai_problems: problems,
  },
}];
