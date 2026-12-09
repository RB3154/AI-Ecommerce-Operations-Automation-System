'use strict';
// n8n's Postgres node fills in $1, $2 ... in the WHOLE query text, comments included, and evaluates {{ }}
// expressions everywhere too. A value with a line break (a customer's message!) put into a comment ends the
// comment, and the rest becomes SQL. So Module 5's SQL must never write a $-number or {{ inside a comment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.resolve(__dirname, '..', '..', 'code-nodes', 'module-5-product-recommendations');

test('sql: no $-number placeholders and no {{ }} inside comments (Module 5)', () => {
  const files = fs.readdirSync(DIR).filter((x) => x.endsWith('.sql'));
  for (const f of files) {
    fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').forEach((line, i) => {
      const comment = line.indexOf('--') >= 0 ? line.slice(line.indexOf('--')) : '';
      assert.ok(!/\$\d/.test(comment), `${f}:${i + 1} has a $-number in a comment: ${line.trim()}`);
      assert.ok(!/\{\{/.test(comment), `${f}:${i + 1} has {{ in a comment: ${line.trim()}`);
    });
  }
  assert.ok(files.length >= 2);
});
