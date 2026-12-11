'use strict';
// Read-only database checks: one SELECT, run as ecommerce_app (the role n8n uses) through the postgres container.
// Rows come back as JSON objects. Only SELECTs belong here: the scripts never change data themselves.
const { execFileSync } = require('node:child_process');
const { ROOT } = require('./env');

function queryRows(sql) {
  if (!/^\s*(SELECT|WITH)\b/i.test(sql)) throw new Error('queryRows only runs SELECT queries');
  const wrapped = `SELECT coalesce(json_agg(t), '[]'::json) FROM (${sql.trim().replace(/;\s*$/, '')}) t`;
  const out = execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'ecommerce_app', '-d', 'ecommerce',
    '-v', 'ON_ERROR_STOP=1', '-At', '-c', wrapped], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out.trim() || '[]');
}

// A text value as a SQL literal (for ids the scripts made themselves).
const lit = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

module.exports = { queryRows, lit };
