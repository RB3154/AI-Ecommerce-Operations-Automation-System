// Runs an n8n Code-node file outside n8n, for unit tests.
// The file is the exact text pasted into the node; n8n's globals are passed in as fakes.
//
//   const out = await runCodeNode('code-nodes/module-7-business-report/01-set-report-period.js', {
//     input: [{...}],                     // $input items (json only)
//     env: { AI_PROVIDER: 'groq' },       // $env
//     nodes: { 'Node name': { json: {...}, isExecuted: true } },   // $('Node name')
//     now: new Date('2026-12-03T03:45:00Z'),                       // fixed clock
//   });
//   // out = array of the json objects the node returned
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function fixedDate(now) {
  if (!now) return Date;
  const t = now.getTime();
  return class FixedDate extends Date {
    constructor(...args) { if (args.length === 0) super(t); else super(...args); }
    static now() { return t; }
  };
}

async function runCodeNode(relPath, stubs = {}) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const items = (stubs.input || [{}]).map((json) => ({ json }));
  const $input = { first: () => items[0], all: () => items, item: items[0] };
  const nodes = stubs.nodes || {};
  const $ = (name) => {
    const n = nodes[name];
    if (!n) throw new Error(`Referenced node doesn't exist or hasn't run: ${name}`);
    return { first: () => ({ json: n.json || {} }), all: () => [{ json: n.json || {} }], isExecuted: n.isExecuted !== false };
  };
  const fn = new AsyncFunction('$input', '$env', '$', '$execution', 'Date', code);
  const out = await fn($input, stubs.env || {}, $, { id: stubs.executionId || 'test-exec' }, fixedDate(stubs.now));
  return out.map((i) => i.json);
}

module.exports = { runCodeNode };
