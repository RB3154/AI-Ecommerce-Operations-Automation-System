'use strict';
// Tests for code-nodes/module-2b-ai-customer-support/12-langfuse-record.js
// Runs after "Finish run": builds one OTLP/JSON trace (question, chunks read, tools, reply) for Langfuse.
// Output: [] when the message never reached the AI stage, else [{ otlp, summary }].
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('../module-7/harness');

const FILE = 'code-nodes/module-2b-ai-customer-support/12-langfuse-record.js';
const NOW = new Date('2026-12-11T06:00:00Z');

const validate = (message = 'How long does a refund take?', email = 'kavya.reddy@example.com') => ({
  json: { ok: true, errors: [], msg: { message_id: 'm-1', session_id: 'sess-42', customer_email: email, message,
    channel: 'webhook' } },
});
const decide = (route = 'answer', reason = null) => ({
  json: { route, reason, form: { intent: 'refund_inquiry', confidence: 0.93, order_number: null } },
});
// As in run 805: the heading ("Refund Policy · How refunds are paid") opens pageContent; metadata.title is the document.
const chunk = (id, heading, text) => ({ type: 'text', text: JSON.stringify({ pageContent: `${heading}\n${text}`,
  metadata: { source_type: 'policy', slug: id.split(':')[1], title: heading.split(' · ')[0], chunk_id: id } }) });
// The knowledge-base observation exactly as n8n 2.49.8 hands it to the agent (run 805): JSON inside JSON.
const kbObs = (chunks) => JSON.stringify([{ response: chunks }]);
const kbStep = (chunks) => ({ action: { tool: 'search_knowledge_base', toolInput: { input: 'refund time' } },
  observation: kbObs(chunks) });
const REPLY = 'Card, UPI and net banking refunds usually reach the customer within 5 to 7 business days after approval.';
const replyEnding = (outcome, extra = {}) => ({ json: { details: { outcome, ...extra }, body: null } });

const answered = (over = {}) => ({
  'Validate message': validate(),
  'Decide route': decide(),
  'Answer with tools': { json: { output: REPLY, intermediateSteps: [kbStep([
    chunk('policy:refunds:3', 'Refund Policy · How refunds are paid', 'Approved refunds go back to the original payment method within 5 to 7 business days.'),
    chunk('policy:returns:1', 'Return Policy · Return window', 'Most products can be returned within 30 days.'),
  ])] } },
  'Check reply': { json: { ok: true, reply: REPLY, problems: [], escalate_reason: null,
    tools_used: ['search_knowledge_base'], sources: ['refunds', 'returns'] } },
  Reply: replyEnding('answered'),
  ...over,
});

const run = (nodes) => runCodeNode(FILE, { input: [{}], nodes, now: NOW, executionId: '805' });
const attrs = (span) => Object.fromEntries(span.attributes.map((a) => [a.key,
  a.value.stringValue ?? a.value.arrayValue?.values.map((v) => v.stringValue) ?? a.value.intValue ?? a.value.doubleValue]));
const spansOf = (out) => out[0].otlp.resourceSpans[0].scopeSpans[0].spans;

test('langfuse record: no trace when the message never reached the AI stage (invalid, duplicate, save failed)', async () => {
  const out = await run({ 'Validate message': validate(), Reply: replyEnding('invalid') });
  assert.deepEqual(out, []);
});

test('langfuse record: answered message → root span with question in, reply out, ending tag and run number', async () => {
  const out = await run(answered());
  assert.equal(out.length, 1);
  const root = spansOf(out).find((s) => !s.parentSpanId);
  const a = attrs(root);
  assert.equal(a['langfuse.trace.name'], '2b support answer');
  assert.equal(root.name, '2b support answer');
  assert.equal(a['langfuse.observation.input'], 'How long does a refund take?');
  assert.equal(a['langfuse.observation.output'], REPLY);
  assert.equal(a['langfuse.session.id'], 'sess-42');
  assert.deepEqual(a['langfuse.trace.tags'], ['module-2b', 'answered']);
  assert.equal(a['langfuse.trace.metadata.ending'], 'answered');
  assert.equal(a['langfuse.trace.metadata.intent'], 'refund_inquiry');
  assert.equal(a['langfuse.trace.metadata.n8n_execution_id'], '805');
  assert.equal(a['langfuse.trace.metadata.tools_used'], 'search_knowledge_base');
  assert.equal(out[0].summary, 'answered · 1 tool call · 2 chunks');
});

test('langfuse record: the knowledge-base search becomes a child "retriever" span listing each chunk read, in order', async () => {
  const spans = spansOf(await run(answered()));
  const root = spans.find((s) => !s.parentSpanId);
  const kb = spans.find((s) => s.parentSpanId);
  assert.equal(spans.length, 2);
  assert.equal(kb.parentSpanId, root.spanId);
  assert.equal(kb.traceId, root.traceId);
  const a = attrs(kb);
  assert.equal(kb.name, 'search_knowledge_base');
  assert.equal(a['langfuse.observation.type'], 'retriever');
  assert.equal(a['langfuse.observation.input'], 'refund time');
  const chunks = JSON.parse(a['langfuse.observation.output']);
  assert.deepEqual(chunks.map((c) => c.chunk_id), ['policy:refunds:3', 'policy:returns:1']);
  assert.match(chunks[0].text, /5 to 7 business days/);
  assert.equal(chunks[0].title, 'Refund Policy');
});

test('langfuse record: escalated by the route (no AI answer) → holding reply as output, reason in metadata, no child spans', async () => {
  const out = await run({
    'Validate message': validate('I want to talk to a person'),
    'Decide route': decide('escalate', 'human_requested'),
    Escalation: { json: { reason: 'human_requested', reply: 'Thanks for your message. A member of our team will look at it and get back to you soon.' } },
    Reply: replyEnding('escalated', { reason: 'human_requested' }),
  });
  const spans = spansOf(out);
  assert.equal(spans.length, 1);
  const a = attrs(spans[0]);
  assert.match(a['langfuse.observation.output'], /A member of our team/);
  assert.equal(a['langfuse.trace.metadata.escalation_reason'], 'human_requested');
  assert.deepEqual(a['langfuse.trace.tags'], ['module-2b', 'escalated']);
  assert.equal(out[0].summary, 'escalated (human_requested) · 0 tool calls · 0 chunks');
});

test('langfuse record: a draft blocked by the reply check is kept in metadata with the problems found', async () => {
  const blocked = 'We have processed your refund of ₹2,499.';
  const out = await run(answered({
    'Answer with tools': { json: { output: blocked, intermediateSteps: [] } },
    'Check reply': { json: { ok: false, reply: blocked, problems: ['no_tool_used', 'refund_promise'],
      escalate_reason: 'reply_check_failed', tools_used: [], sources: [] } },
    Escalation: { json: { reason: 'reply_check_failed', reply: 'Thanks for your message. A member of our team will look at it and get back to you soon.' } },
    Reply: replyEnding('escalated', { reason: 'reply_check_failed' }),
  }));
  const a = attrs(spansOf(out)[0]);
  assert.equal(a['langfuse.trace.metadata.draft_not_sent'], blocked);
  assert.equal(a['langfuse.trace.metadata.check_problems'], 'no_tool_used, refund_promise');
  assert.match(a['langfuse.observation.output'], /A member of our team/);
});

test('langfuse record: email addresses and phone numbers are masked in the question, reply and user id', async () => {
  const out = await run(answered({
    'Validate message': validate('Mail me at priya.sharma@example.com or call +91 98765 43210, where is #97338484?', 'priya.sharma@example.com'),
    'Check reply': { json: { ok: true, reply: 'We will write to priya.sharma@example.com about #97338484.', problems: [],
      escalate_reason: null, tools_used: ['search_knowledge_base'], sources: [] } },
  }));
  const a = attrs(spansOf(out).find((s) => !s.parentSpanId));
  const all = JSON.stringify(out);
  assert.doesNotMatch(all, /priya\.sharma@/);
  assert.doesNotMatch(all, /98765\s?43210/);
  assert.equal(a['langfuse.user.id'], 'p***@example.com');
  assert.match(a['langfuse.observation.input'], /p\*\*\*@example\.com/);
  assert.match(a['langfuse.observation.input'], /\[phone\]/);
  assert.match(a['langfuse.observation.input'], /#97338484/, 'order numbers stay readable');
});

test('langfuse record: at most 4 chunks, each cut to 600 characters; other tool results cut to 2000', async () => {
  const long = 'x'.repeat(900);
  const many = [1, 2, 3, 4, 5, 6].map((i) => chunk(`policy:faq:${i}`, 'FAQ', long));
  const orderObs = JSON.stringify([{ result: { found: true, notes: 'y'.repeat(5000) } }]);
  const out = await run(answered({ 'Answer with tools': { json: { output: REPLY, intermediateSteps: [
    kbStep(many),
    { action: { tool: 'get_order_status', toolInput: { order_number: '97338484' } }, observation: orderObs },
  ] } } }));
  const spans = spansOf(out).filter((s) => s.parentSpanId);
  const kb = JSON.parse(attrs(spans[0])['langfuse.observation.output']);
  assert.equal(kb.length, 4);
  assert.ok(kb.every((c) => c.text.length <= 600));
  const order = attrs(spans[1]);
  assert.equal(order['langfuse.observation.type'], 'tool');
  assert.ok(order['langfuse.observation.output'].length <= 2000);
  assert.equal(order['langfuse.observation.input'], '{"order_number":"97338484"}');
});

test('langfuse record: OTLP shape — hex ids, nanosecond times as digit strings, service name', async () => {
  const out = await run(answered());
  const rs = out[0].otlp.resourceSpans[0];
  assert.equal(rs.resource.attributes.find((x) => x.key === 'service.name').value.stringValue, 'n8n-module-2b');
  for (const s of rs.scopeSpans[0].spans) {
    assert.match(s.traceId, /^[0-9a-f]{32}$/);
    assert.match(s.spanId, /^[0-9a-f]{16}$/);
    assert.match(s.startTimeUnixNano, /^\d+$/);
    assert.match(s.endTimeUnixNano, /^\d+$/);
    assert.equal(s.kind, 1);
  }
  assert.equal(rs.scopeSpans[0].spans[0].endTimeUnixNano, String(BigInt(NOW.getTime()) * 1000000n));
});

test('langfuse record: the 2b export runs this exact file after Reply, and neither node can fail the run', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..', '..');
  const [w] = JSON.parse(fs.readFileSync(path.join(root, 'workflows/modules/module-2b-ai-customer-support.json'), 'utf8'));
  const node = (name) => w.nodes.find((n) => n.name === name);
  assert.equal(node('Build Langfuse record').parameters.jsCode, fs.readFileSync(path.join(root, FILE), 'utf8'));
  assert.ok(w.connections.Reply.main[0].some((c) => c.node === 'Build Langfuse record'));
  assert.equal(w.connections['Build Langfuse record'].main[0][0].node, 'Send to Langfuse');
  for (const name of ['Build Langfuse record', 'Send to Langfuse']) assert.equal(node(name).onError, 'continueRegularOutput');
  const send = node('Send to Langfuse');
  assert.equal(send.parameters.url, 'https://cloud.langfuse.com/api/public/otel/v1/traces');
  assert.equal(send.credentials.httpHeaderAuth.name, 'Langfuse OTLP');
  assert.ok(send.parameters.options.timeout <= 5000);
});
