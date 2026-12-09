'use strict';
// Runs a short inline SQL script as ecommerce_app (the role n8n uses) inside BEGIN ... ROLLBACK, for
// node:test checks of the schema itself (constraints, grants, settings). Nothing stays in the database.
//   const r = runSql("SELECT 1 AS one");   // { ok: true, rows: [{ one: 1 }] }  or  { ok: false, error: '...' }
// The last statement must be a single SELECT; its rows come back as JSON.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

function runSql(sql, { setup = '' } = {}) {
  const q = sql.trim().replace(/;\s*$/, '');  const script = [
    '\\set ON_ERROR_STOP on',
    'BEGIN;',
    setup,
    `SELECT coalesce(json_agg(t), '[]')::jsonb::text FROM (${q}) t;`,
    'ROLLBACK;',
  ].join('\n');
  const r = spawnSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c',
    'PGPASSWORD="$ECOMMERCE_DB_PASSWORD" psql -h localhost -U ecommerce_app -d ecommerce -q -At -f -'],
  { cwd: ROOT, input: script, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  // psql run through `docker compose exec` can exit 0 after an error, so the error text decides.
  const lines = (r.stdout || '').trim().split('\n').filter((l) => l.startsWith('['));
  if (r.status !== 0 || /ERROR:/.test(r.stderr || '') || lines.length === 0) {
    return { ok: false, error: (r.stderr || '').trim() || 'no result' };
  }
  return { ok: true, rows: JSON.parse(lines[lines.length - 1]) };
}

module.exports = { runSql };
