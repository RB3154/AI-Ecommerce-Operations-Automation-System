'use strict';
// n8n's Postgres node fills in $1, $2 ... in the WHOLE query text, comments included. A value with a line
// break (a customer's chat message!) put into a comment ends the comment, and the rest becomes SQL.
// So Module 2's SQL must never write a $-number inside a comment (same rule as Module 7).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', 'code-nodes');
const DIRS = ['module-2a-build-knowledge-base', 'module-2b-ai-customer-support'];

test('sql: no $-number placeholders inside comments (Module 2a and 2b)', () => {
  let files = 0;
  for (const d of DIRS) {
    for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith('.sql'))) {
      files += 1;
      fs.readFileSync(path.join(ROOT, d, f), 'utf8').split('\n').forEach((line, i) => {
        const comment = line.indexOf('--') >= 0 ? line.slice(line.indexOf('--')) : '';
        assert.ok(!/\$\d/.test(comment), `${d}/${f}:${i + 1} has a $-number in a comment: ${line.trim()}`);
      });
    }
  }
  assert.ok(files >= 3);
});
