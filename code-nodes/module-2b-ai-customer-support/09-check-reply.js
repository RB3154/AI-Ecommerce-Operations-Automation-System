// Check reply: code decides whether the AI agent's reply may be sent to the customer.
// Input: the AI Agent item { output, intermediateSteps: [{ action: { tool, toolInput }, observation }] }
//        ("Return Intermediate Steps" must be on). An agent error arrives as { error } (On Error = Continue).
// Output: { ok, reply, problems, escalate_reason, tools_used, sources }
// Any problem → ok false → the customer gets the holding reply and a person takes over.
const MAX_LEN = 700;
const MIN_LEN = 20;

const agent = $input.first().json;
const message = $('Validate message').first().json.msg.message || '';
const intent = $('Decide route').first().json.form?.intent ?? null;

const reply = typeof agent.output === 'string' ? agent.output.trim() : '';
const steps = Array.isArray(agent.intermediateSteps) ? agent.intermediateSteps : [];
const calls = steps.map((s) => ({
  tool: String(s?.action?.tool ?? s?.tool ?? ''),
  obs: typeof s?.observation === 'string' ? s.observation : JSON.stringify(s?.observation ?? ''),
}));
const toolsUsed = [...new Set(calls.map((c) => c.tool).filter(Boolean))];

// Observations can be JSON inside JSON, so quotes may arrive escaped (\"): allow backslashes in the patterns.
const q = '\\\\*"';
const FOUND = new RegExp(`${q}found${q}\\s*:\\s*true`);
const SLUG = new RegExp(`${q}slug${q}\\s*:\\s*${q}([^"\\\\]+)`, 'g');
// Product chunks have an empty slug: they are named by their chunk id ("product:8000000001").
const PRODUCT_CHUNK = new RegExp(`${q}chunk_id${q}\\s*:\\s*${q}(product:\\d+)`, 'g');
const knowledgeCalls = calls.filter((c) => c.tool === 'search_knowledge_base' && /pageContent/.test(c.obs));
const sources = [...new Set(knowledgeCalls.flatMap((c) =>
  [...c.obs.matchAll(SLUG), ...c.obs.matchAll(PRODUCT_CHUNK)].map((m) => m[1])))];
const used = (tool) => calls.some((c) => c.tool === tool && FOUND.test(c.obs));

const done = (problems, escalate_reason) =>
  [{ json: { ok: problems.length === 0, reply, problems, escalate_reason, tools_used: toolsUsed, sources } }];

if (!reply) return done(['ai_unavailable'], 'ai_unavailable');
if (/^handoff[.!]?$/i.test(reply)) return done(['ai_could_not_answer'], 'ai_could_not_answer');

const problems = [];
if (toolsUsed.length === 0) problems.push('no_tool_used');

// Every number in the reply must appear in a tool result or in the customer's own message.
// "3,999", "3999.00" and "3999" count as the same number.
const norm = (n) => n.replace(/,/g, '').replace(/\.0+$/, '');
const numbers = (text) => (text.match(/\d[\d,]*(?:\.\d+)?/g) || []).map(norm);
const known = new Set([...calls.flatMap((c) => numbers(c.obs)), ...numbers(message)]);
for (const n of new Set(numbers(reply))) if (!known.has(n)) problems.push(`unknown number: ${n}`);

// No refund, discount or compensation may be promised or offered. A sentence that says NO to one is fine
// (the FAQ itself says "We do not offer ... discounts"); explaining the written refund timing is fine too.
const PROMISE = [
  /\b(we|i)\s*('ll|will|have|'ve|am going to|are going to|can)\s+(\w+\s+){0,3}(refund|reimburse|credit)/i,
  // A refund done for this customer ("processed your refund", "a full refund"), not the policy's
  // "Approved refunds go back to …" (Phase 6 AI set Q7): the plural or a bare adjective is a description.
  /\b(processed|issued|initiated|approved|arranged)\s+(a|an|your|the|this|that)\s+(\w+\s+)?refund\b(?!s)/i,
  /\b(your|this|that)\s+refund\s+(has|had|is|was|will)\s+(been\s+|be\s+)?(processed|issued|initiated|approved|arranged|sent|credited)/i,
  /\b(discounts?|compensat\w*|coupons?|vouchers?|cashback|free of (charge|cost))\b/i,
];
const NO = /\b(not|no|don't|cannot|can't|unable|never|doesn't|isn't)\b/i;
const sentences = reply.split(/(?<=[.!?])\s+/);
if (sentences.some((s) => PROMISE.some((p) => p.test(s)) && !NO.test(s))) problems.push('refund or discount promise');

// The store has no back-in-stock alerts: a sentence that offers to notify / email / remind the customer
// about availability is an invented service (sq-005 did this). The tracking email after shipping is real.
const NOTIFY = /\b(notif\w*|alert\w*|remind\w*|let you know|keep you (posted|updated)|e-?mail you|message you|ping you)\b/i;
const STOCK = /\b(available|availability|in stock|restock\w*)\b/i;
if (sentences.some((s) => NOTIFY.test(s) && STOCK.test(s))) problems.push('offers a service the store does not have');

// Hinglish is written in English letters, so the reply must be too: Hindi script only when the customer used it.
const DEVANAGARI = /[ऀ-ॿ]/;
if (DEVANAGARI.test(reply) && !DEVANAGARI.test(message)) problems.push('wrong script');

if (/https?:\/\/|www\.|<\/?[a-z][^>]*>|\]\(|\*\*|__|`|^\s*#{1,6}\s|^\s*[-*]\s/im.test(reply)) problems.push('contains a link or markup');
if (reply.length > MAX_LEN) problems.push('too long');
if (reply.length < MIN_LEN) problems.push('too short');

// Policy and product-detail answers must come from an approved knowledge chunk, unless the matching
// database tool answered (an order for delivery questions, a product for stock questions).
const needsKnowledge =
  ['return_inquiry', 'refund_inquiry', 'general_inquiry'].includes(intent) ||
  (intent === 'shipping_inquiry' && !used('get_order_status')) ||
  (intent === 'product_inquiry' && !used('get_product_availability'));
if (needsKnowledge && knowledgeCalls.length === 0) problems.push('no approved knowledge');

return done(problems, problems.length ? `reply_check_failed: ${problems[0]}` : null);
