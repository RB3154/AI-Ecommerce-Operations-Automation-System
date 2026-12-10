'use strict';
// Like tests/module-2/pg.js queryFile, but runs the workflow SQL at the TOP level, exactly as n8n's Postgres
// node does. Needed for queries that start with a data-changing WITH (INSERT/UPDATE inside a CTE), which
// Postgres refuses inside another query. Still BEGIN ... ROLLBACK as ecommerce_app: nothing stays.
// Rows come back via psql's CSV output and are typed back: '' -> null, t/f -> booleans, numbers -> numbers,
// JSON objects/arrays -> parsed. Same signature and result as queryFile.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

function stripQuery(sql) {
  return sql.replace(/\r\n/g, '\n').split('\n').filter((l) => !/^\s*--/.test(l)).join('\n').trim().replace(/;\s*$/, '');
}
function literal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'object' && typeof v.sql === 'string') return v.sql;
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

// Minimal CSV parser (quotes, doubled quotes, newlines inside quotes).
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false; let wasQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') { quoted = true; wasQuoted = true; } else if (ch === ',') { row.push({ cell, wasQuoted }); cell = ''; wasQuoted = false; } else if (ch === '\n') {
      row.push({ cell, wasQuoted }); rows.push(row); row = []; cell = ''; wasQuoted = false;
    } else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) { row.push({ cell, wasQuoted }); rows.push(row); }
  return rows;
}
function typed({ cell, wasQuoted }) {
  if (cell === '' && !wasQuoted) return null;
  if (cell === 't') return true;
  if (cell === 'f') return false;
  if (/^-?\d+(\.\d+)?$/.test(cell)) return Number(cell);
  if (/^[[{]/.test(cell)) { try { return JSON.parse(cell); } catch { /* plain text */ } }
  return cell;
}

const MARK = '__M3_RESULT__';
const BS = String.fromCharCode(92);   // a backslash, for psql meta-commands (\set, \pset, \echo)
function queryFileTop(relPath, { params = [], setup = '', after = '' } = {}) {
  let q = stripQuery(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
  for (let i = params.length; i >= 1; i--) q = q.split(`$${i}`).join(literal(params[i - 1]));
  const script = [
    BS + 'set ON_ERROR_STOP on', 'BEGIN;', setup,
    BS + 'pset format csv', BS + 'pset tuples_only off', `${BS}echo ${MARK}`, `${q};`, `${BS}echo ${MARK}`,
    after ? `${after.replace(/;\s*$/, '')};` : '', `${BS}echo ${MARK}`,
    'ROLLBACK;',
  ].join('\n');
  // Safety: refuse to run unless the script really starts a transaction and stops on the first error.
  if (!script.startsWith(`${BS}set ON_ERROR_STOP on\nBEGIN;`)) throw new Error('pg-top: unsafe script');
  const out = execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c',
    'PGPASSWORD="$ECOMMERCE_DB_PASSWORD" psql -h localhost -U ecommerce_app -d ecommerce -q -f -'],
  { cwd: ROOT, input: script, encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
  const parts = out.replace(/\r\n/g, '\n').split(`${MARK}\n`);
  const toRows = (block) => {
    const csv = parseCsv(block.trim() ? block.replace(/\n$/, '') : '');
    if (csv.length === 0) return [];
    const header = csv[0].map((h) => h.cell);
    return csv.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, typed(r[i])])));
  };
  const rows = toRows(parts[1] || '');
  return after ? { rows, after: toRows(parts[2] || '') } : rows;
}

module.exports = { queryFileTop };
