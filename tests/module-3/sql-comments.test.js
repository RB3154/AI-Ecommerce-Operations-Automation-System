'use strict';
// n8n's Postgres node fills in $1, $2 ... in the WHOLE query text, comments included, and evaluates {{ }}
// expressions everywhere too. A value with a line break put into a comment ends the comment, and the rest
// becomes SQL. So Module 3's SQL must never write a $-number or {{ inside a comment.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIRS = ['module-3a-return-requests', 'module-3b-refund-decision']
  .map((d) => path.resolve(__dirname, '..', '..', 'code-nodes', d))
  .filter((d) => fs.existsSync(d));

test('sql: no $-number placeholders and no {{ }} inside comments (Module 3)', () => {
  let count = 0;
  for (const dir of DIRS) {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
      count++;
      fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((line, i) => {
        const comment = line.indexOf('--') >= 0 ? line.slice(line.indexOf('--')) : '';
        assert.ok(!/\$\d/.test(comment), `${f}:${i + 1} has a $-number in a comment: ${line.trim()}`);
        assert.ok(!/\{\{/.test(comment), `${f}:${i + 1} has {{ in a comment: ${line.trim()}`);
      });
    }
  }
  assert.ok(count >= 3);
});
