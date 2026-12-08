'use strict';
// Runs a workflow SQL file as ecommerce_app (the role n8n uses) and returns its rows, for node:test.
// Everything happens inside BEGIN ... ROLLBACK, so fixtures never stay in the database, and the app
// role needs no extra rights (it cannot create temp tables or delete rows).
//
//   const rows = queryFile('code-nodes/.../01-x.sql', { params: ['1005', 'a@b.c'], setup: 'INSERT ...;' });
//
// params are sent as SQL literals for $1, $2 ... (the same placeholders n8n's Query Parameters fill in).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

function stripQuery(sql) {
  const lines = sql.replace(/\r\n/g, '\n').split('\n').filter((l) => !/^\s*--/.test(l));
  return lines.join('\n').trim().replace(/;\s*$/, '');
}

// A param can also be { sql: '(SELECT ...)' }: inserted as written, for values that only exist inside the
// test's transaction (for example the id of a row the setup just inserted).
function literal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'object' && typeof v.sql === 'string') return v.sql;
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

// after (optional): a SELECT run after the query, still inside the same transaction, to check what the
// query changed. Then the result is { rows, after } instead of just rows.
function queryFile(relPath, { params = [], setup = '', after = '' } = {}) {
  let q = stripQuery(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
  // replace $N from the highest number down, so $1 never eats the start of $10
  for (let i = params.length; i >= 1; i--) q = q.split(`$${i}`).join(literal(params[i - 1]));
  const script = [
    '\\set ON_ERROR_STOP on',
    'BEGIN;',
    setup,
    // ::jsonb::text prints the whole result on one line (json_agg alone puts line breaks between rows)
    // a data-changing query (INSERT ... RETURNING) can't sit in FROM (...), so it runs in a WITH clause
    `WITH t AS (${q}) SELECT coalesce(json_agg(t), '[]')::jsonb::text FROM t;`,
    after ? `SELECT coalesce(json_agg(a), '[]')::jsonb::text FROM (${after.replace(/;\s*$/, '')}) a;` : '',
    'ROLLBACK;',
  ].join('\n');
  const out = execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c',
    'PGPASSWORD="$ECOMMERCE_DB_PASSWORD" psql -h localhost -U ecommerce_app -d ecommerce -q -At -f -'],
  { cwd: ROOT, input: script, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  const lines = out.trim().split('\n').filter((l) => l.startsWith('['));
  if (after) return { rows: JSON.parse(lines[lines.length - 2]), after: JSON.parse(lines[lines.length - 1]) };
  return JSON.parse(lines[lines.length - 1]);
}

module.exports = { queryFile };
