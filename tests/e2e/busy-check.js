#!/usr/bin/env node
'use strict';
// Phase 6 gap EH-5: a copy of a Shopify delivery that is still being processed gets 503 "busy" (so Shopify keeps
// retrying in case the first run never finishes), and the ticket's clock is not moved.
// Writes 1 test ticket in processed_events (event id busy-check-<run>), sends 1 signed checkouts/create copy to the
// published Module 4a, then marks the ticket completed so the 20-minute sweep never releases it (no Slack).
// Sends no email or Slack. Ask before running it. Run from the project root: node tests/e2e/busy-check.js
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { secret, ROOT } = require('../lib/env');
const { postShopify } = require('../lib/http');
const { queryRows, lit } = require('../lib/db');
const { maskEmail } = require('../lib/mask');

const execSql = (sql) => execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'ecommerce_app', '-d', 'ecommerce',
  '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function main() {
  const id = `busy-check-${Date.now().toString(36)}`;
  const ticket = () => queryRows(`SELECT status, received_count, last_received_at FROM processed_events
                                   WHERE source = 'shopify' AND event_id = ${lit(id)}`)[0];
  // A ticket as if another run claimed it 5 minutes ago and is still working (the sweep only takes > 20 minutes).
  execSql(`INSERT INTO processed_events (source, event_type, event_id, status, first_received_at, last_received_at, execution_reference)
           VALUES ('shopify', 'checkouts/create', ${lit(id)}, 'processing', now() - interval '5 minutes', now() - interval '5 minutes', 'busy-check')`);
  const before = ticket();
  let ok = false;
  try {
    const payload = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/sample-payloads/shopify-checkouts-create.json'), 'utf8'));
    const res = await postShopify('/webhook/shopify/checkouts-create', payload,
      { topic: 'checkouts/create', webhookId: id, secret: secret('SHOPIFY_WEBHOOK_SECRET') });
    const after = ticket();
    const checks = [
      ['HTTP 503', res.status === 503, res.status],
      ['body status "busy"', res.json?.status === 'busy', JSON.stringify(res.json)],
      ['ticket still processing', after.status === 'processing', after.status],
      ['received_count 1 → 2', after.received_count === before.received_count + 1, `${before.received_count} → ${after.received_count}`],
      ['last_received_at unchanged', after.last_received_at === before.last_received_at, `${before.last_received_at} → ${after.last_received_at}`],
    ];
    for (const [name, pass, got] of checks) console.log(maskEmail(`${pass ? 'PASS' : 'FAIL'} ${name} (got ${got})`));
    ok = checks.every((c) => c[1]);
  } finally {
    execSql(`UPDATE processed_events SET status = 'completed', completed_at = now() WHERE source = 'shopify' AND event_id = ${lit(id)}`);
    console.log(`Ticket ${id} marked completed (cleanup).`);
  }
  console.log(ok ? 'Busy check passed.' : 'Busy check FAILED.');
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.log(maskEmail(`FAIL: ${e.message}`)); process.exit(1); });
