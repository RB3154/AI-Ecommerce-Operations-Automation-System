'use strict';
// tests/module-7/harness.js runCodeNode, plus Node's require() for Code nodes that use the 'crypto' built-in
// (n8n allows it through NODE_FUNCTION_ALLOW_BUILTIN=crypto). The harness builds the node's code with
// new AsyncFunction, which only sees globals, so require is offered as a global while the node runs.
// Only 'crypto' is allowed, like in n8n.
const { runCodeNode: base } = require('../module-7/harness');

function nodeRequire(name) {
  if (name !== 'crypto') throw new Error(`Cannot find module '${name}' (only crypto is allowed)`);
  return require('node:crypto');
}

async function runCodeNode(relPath, stubs = {}) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'require');
  globalThis.require = nodeRequire;
  try { return await base(relPath, stubs); } finally { if (!had) delete globalThis.require; }
}

module.exports = { runCodeNode };
