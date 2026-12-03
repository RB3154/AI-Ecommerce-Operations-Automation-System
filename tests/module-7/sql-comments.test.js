'use strict';
// n8n's Postgres node fills in $1, $2 ... in the WHOLE query text, comments included. A value with a line
// break (like the AI summary) put into a comment ends the comment, and the rest of the value becomes SQL.
// So Module 7's SQL must never write a $-number inside a comment. (Found by end-to-end test 1.)
//   node --test "tests/module-7/*.test.js"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.resolve(__dirname, '..', '..', 'code-nodes', 'module-7-business-report');

test('sql: no $-number placeholders inside comments', () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql'));
  assert.ok(files.length >= 2);
  for (const f of files) {
    fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').forEach((line, i) => {
      const comment = line.indexOf('--') >= 0 ? line.slice(line.indexOf('--')) : '';
      assert.ok(!/\$\d/.test(comment), `${f}:${i + 1} has a $-number in a comment: ${line.trim()}`);
    });
  }
});
