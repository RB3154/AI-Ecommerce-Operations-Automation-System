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

function literal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

function queryFile(relPath, { params = [], setup = '' } = {}) {
  let q = stripQuery(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
  // replace $N from the highest number down, so $1 never eats the start of $10
  for (let i = params.length; i >= 1; i--) q = q.split(`$${i}`).join(literal(params[i - 1]));
  const script = [
    '\\set ON_ERROR_STOP on',
    'BEGIN;',
    setup,
    // ::jsonb::text prints the whole result on one line (json_agg alone puts line breaks between rows)
    `SELECT coalesce(json_agg(t), '[]')::jsonb::text FROM (${q}) t;`,
    'ROLLBACK;',
  ].join('\n');
  const out = execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c',
    'PGPASSWORD="$ECOMMERCE_DB_PASSWORD" psql -h localhost -U ecommerce_app -d ecommerce -q -At -f -'],
  { cwd: ROOT, input: script, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  const line = out.trim().split('\n').filter((l) => l.startsWith('[')).pop();
  return JSON.parse(line);
}

module.exports = { queryFile };
