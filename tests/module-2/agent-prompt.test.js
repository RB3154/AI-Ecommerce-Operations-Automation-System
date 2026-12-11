'use strict';
// The 2b agent's system message lives in two places: code-nodes/…/06-agent-prompts.md (documented copy) and the
// workflow export (what n8n runs). They must stay identical, and must contain the general-delivery rule (Phase 6 Q9).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const md = fs.readFileSync('code-nodes/module-2b-ai-customer-support/06-agent-prompts.md', 'utf8');
const mdSystem = md.split('## System message')[1].match(/```\r?\n([\s\S]*?)\r?\n```/)[1].replace(/\r\n/g, '\n');
let wf = JSON.parse(fs.readFileSync('workflows/modules/module-2b-ai-customer-support.json', 'utf8'));
wf = Array.isArray(wf) ? wf[0] : wf;
const exported = wf.nodes.find((n) => n.name === 'Answer with tools').parameters.options.systemMessage.replace(/\r\n/g, '\n');

test('agent prompt: the export runs exactly the documented system message', () => {
  assert.equal(exported.trim(), mdSystem.trim());
});

test('agent prompt (Q9 fix): general delivery-time questions go to the knowledge base, not "ask for an order number"', () => {
  assert.match(exported, /general questions about delivery times[^\n]*search_knowledge_base/i);
  assert.match(exported, /about ONE specific order/);
});
