// Module 2b · AI Customer Support
// n8n node: "Build Langfuse record" (Code node, Mode: Run Once for All Items, Language: JavaScript)
//
// Runs after "Finish run", so the customer already has the reply. Builds ONE trace for Langfuse (OTLP/JSON):
//   root span   "2b support answer": the question in, what the customer got out, the ending, topic, run number
//   child spans one per tool the agent called; the knowledge-base search lists each chunk it read, in order
// The next node ("Send to Langfuse") posts it. n8n's own OpenTelemetry trace keeps timing and tokens; this one adds
// the words. Emails are masked everywhere; phone numbers in the customer's message and the AI's text.
// Output: [] when the message never reached the AI stage (invalid, duplicate, save or context failed): nothing sent.
//         [{ otlp, summary }] otherwise.

const MAX_CHUNKS = 4;
const CHUNK_CHARS = 600;
const TOOL_CHARS = 2000;
const TEXT_CHARS = 4000;

const ran = (name) => { try { return $(name).isExecuted === true; } catch { return false; } };
const get = (name) => (ran(name) ? $(name).first().json : null);

if (!ran('Decide route')) return [];

const maskEmail = (t) => String(t ?? '').replace(/([^\s@<>"'(),;:])[^\s@<>"'(),;:]*@([^\s@<>"'(),;:]+)/g, '$1***@$2');
const maskPhone = (t) => String(t ?? '').replace(/(?<![#\w])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[phone]');
const maskText = (t) => maskPhone(maskEmail(t));
const cut = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

const msg = get('Validate message')?.msg || {};
const route = get('Decide route') || {};
const agent = get('Answer with tools');
const check = get('Check reply');
const escalation = get('Escalation');
const details = get('Reply')?.details || {};

const ending = details.outcome || (escalation ? 'escalated' : 'answered');
const reason = details.reason ?? escalation?.reason ?? null;
const customerGot = ending === 'answered' ? (check?.reply ?? '') : (escalation?.reply ?? '');

// Knowledge-base observations arrive as JSON inside JSON (strings in arrays in strings): walk down and keep
// every object that has pageContent.
const findChunks = (value, found = []) => {
  if (typeof value === 'string') {
    const s = value.trim();
    if (s.startsWith('{') || s.startsWith('[')) { try { findChunks(JSON.parse(s), found); } catch { /* plain text */ } }
  } else if (Array.isArray(value)) {
    value.forEach((v) => findChunks(v, found));
  } else if (value && typeof value === 'object') {
    if (typeof value.pageContent === 'string') {
      found.push({ chunk_id: value.metadata?.chunk_id ?? null, title: value.metadata?.title ?? null,
        text: cut(value.pageContent, CHUNK_CHARS) });
    } else {
      Object.values(value).forEach((v) => findChunks(v, found));
    }
  }
  return found;
};

const steps = Array.isArray(agent?.intermediateSteps) ? agent.intermediateSteps : [];
let chunkCount = 0;
const toolCalls = steps.map((s) => {
  const tool = String(s?.action?.tool ?? s?.tool ?? 'tool');
  const toolInput = s?.action?.toolInput ?? {};
  const input = typeof toolInput?.input === 'string' ? toolInput.input : JSON.stringify(toolInput);
  const obs = typeof s?.observation === 'string' ? s.observation : JSON.stringify(s?.observation ?? '');
  if (tool === 'search_knowledge_base') {
    const chunks = findChunks(obs).slice(0, MAX_CHUNKS);
    chunkCount += chunks.length;
    return { tool, type: 'retriever', input: maskEmail(input), output: maskEmail(JSON.stringify(chunks)) };
  }
  return { tool, type: 'tool', input: maskEmail(input), output: cut(maskEmail(obs), TOOL_CHARS) };
});

// ---- OTLP/JSON ----
const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
const nowNano = String(BigInt(Date.now()) * 1000000n);
const str = (key, value) => ({ key, value: { stringValue: String(value) } });
const traceId = hex(32);
const rootId = hex(16);
const span = (spanId, parentSpanId, name, attributes) => ({
  traceId, spanId, ...(parentSpanId ? { parentSpanId } : {}), name, kind: 1,
  startTimeUnixNano: nowNano, endTimeUnixNano: nowNano, attributes, status: { code: 1 },
});

const draftNotSent = check && check.ok === false && check.reply ? check.reply : null;
const metadata = {
  ending,
  escalation_reason: reason,
  intent: route.form?.intent ?? null,
  confidence: route.form?.confidence ?? null,
  tools_used: (check?.tools_used ?? [...new Set(toolCalls.map((c) => c.tool))]).join(', ') || null,
  sources: check?.sources?.length ? check.sources.join(', ') : null,
  check_problems: check?.problems?.length ? check.problems.join(', ') : null,
  draft_not_sent: draftNotSent ? cut(maskText(draftNotSent), TEXT_CHARS) : null,
  message_id: msg.message_id ?? null,
  n8n_execution_id: $execution.id,
};

const rootAttributes = [
  str('langfuse.trace.name', '2b support answer'),
  str('langfuse.session.id', msg.session_id ?? ''),
  str('langfuse.user.id', maskEmail(msg.customer_email ?? '')),
  { key: 'langfuse.trace.tags', value: { arrayValue: { values: [{ stringValue: 'module-2b' }, { stringValue: ending }] } } },
  str('langfuse.observation.input', cut(maskText(msg.message ?? ''), TEXT_CHARS)),
  str('langfuse.observation.output', cut(maskText(customerGot), TEXT_CHARS)),
  ...Object.entries(metadata).filter(([, v]) => v !== null && v !== '').map(([k, v]) => str(`langfuse.trace.metadata.${k}`, v)),
];

const spans = [
  span(rootId, null, '2b support answer', rootAttributes),
  ...toolCalls.map((c) => span(hex(16), rootId, c.tool, [
    str('langfuse.observation.type', c.type),
    str('langfuse.observation.input', c.input),
    str('langfuse.observation.output', c.output),
  ])),
];

const otlp = {
  resourceSpans: [{
    resource: { attributes: [str('service.name', 'n8n-module-2b')] },
    scopeSpans: [{ scope: { name: 'module-2b-langfuse-record', version: '1' }, spans }],
  }],
};

const n = toolCalls.length;
const summary = `${ending}${ending === 'escalated' && reason ? ` (${reason})` : ''} · ${n} tool call${n === 1 ? '' : 's'} · ${chunkCount} chunks`;
return [{ json: { otlp, summary } }];
