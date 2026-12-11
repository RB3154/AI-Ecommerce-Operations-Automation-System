#!/usr/bin/env node
'use strict';
// Phase 6 customer journey: one made-up customer goes through five workflows, in order, the way Shopify and the
// website would call them, and the results are checked in the database and Mailpit after every step.
//
//   1. Module 1   a new paid order arrives (sent twice: the second copy must be a duplicate)
//   2. Module 2b  the customer asks "Where is my order #…?"
//   3. Module 3a  the customer asks to return the shoes
//   4. Module 3b  YOU approve the refund with the link in Slack (the script only waits, up to 15 minutes)
//   5. Module 7   its own numbers query for today must now include the order and the refund (read-only)
//
// Sends real messages: Mailpit emails and Slack alerts. Ask before running it. Secrets are read from .env and never
// printed; customer emails are masked in the output. Run from the project root:
//   node tests/journey/run-journey.js          real run
//   node tests/journey/run-journey.js --dry    print what would be sent, send nothing
const fs = require('node:fs');
const path = require('node:path');
const { secret, readEnv, ROOT } = require('../lib/env');
const { postJson, postShopify } = require('../lib/http');
const { queryRows, lit } = require('../lib/db');
const { findMail } = require('../lib/mailpit');
const { maskEmail } = require('../lib/mask');
const { makeRun, orderPayload, supportPayload, returnPayload } = require('./payloads');
const C = require('./checks');

const DRY = process.argv.includes('--dry');
const WAIT_DECISION_MS = 15 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (line) => console.log(maskEmail(line));

async function poll(fn, { timeoutMs, everyMs = 2000 }) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(everyMs);
  }
}

// Module 7's own metrics SQL (the file the workflow runs), for today's India-time day, read-only.
const METRICS_SQL = fs.readFileSync(path.join(ROOT, 'code-nodes/module-7-business-report/02-get-business-metrics.sql'), 'utf8')
  .split(/\r?\n/).filter((l) => !/^\s*--/.test(l)).join('\n');
function todayMetrics() {
  const IST = 330 * 60000, DAY = 86400000;
  const s = new Date(Date.now() + IST);
  const start = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()) - IST);
  const iso = (d) => d.toISOString();
  const params = [start, new Date(start.getTime() + DAY), new Date(start.getTime() - DAY), start].map((d) => lit(iso(d)));
  const sql = METRICS_SQL.replace(/\$([1-4])\b/g, (_, i) => params[Number(i) - 1]);
  return queryRows(sql)[0].metrics.current;
}

// Emails to this run's own address only (order confirmation 1, return received 2, refund decision 3).
const mailCount = (to, n) => poll(async () => ((await findMail({ to })).length >= n ? true : null), { timeoutMs: 60000 });

let step = 0;
function report(name, result) {
  step += 1;
  say(`${result.ok ? 'PASS' : 'FAIL'} step ${step} ${name}: ${result.detail}`);
  if (!result.ok) process.exit(1);
}

async function main() {
  const run = makeRun();
  // Re-draw the order number until it is unused (journey numbers are #9xxxxxxx; mock orders are #1001…).
  if (!DRY) while (queryRows(`SELECT 1 AS x FROM orders WHERE order_number = ${lit(run.orderNumber)}`).length) run.orderNumber = makeRun().orderNumber;
  const order = orderPayload(run);
  if (DRY) {
    say(`run ${run.runId} (dry run: nothing is sent)`);
    say(`1 POST /webhook/shopify/orders-create (signed, twice) ${JSON.stringify(order)}`);
    say(`2 POST /webhook/support/message ${JSON.stringify(supportPayload(run))}`);
    say(`3 POST /webhook/return-requests ${JSON.stringify(returnPayload(run))}`);
    say('4 wait for a person to Approve in Slack (up to 15 minutes)');
    say('5 Module 7 metrics query for today, before step 1 and after step 4');
    return;
  }
  const env = readEnv();
  say(`Customer journey ${run.runId}: ${run.email}, order ${run.orderNumber} (simulated)`);
  const before = todayMetrics();

  // 1 · Module 1: new order, then the same delivery again.
  const shopify = { topic: 'orders/create', webhookId: run.webhookId, secret: secret('SHOPIFY_WEBHOOK_SECRET', env) };
  const first = await postShopify('/webhook/shopify/orders-create', order, shopify);
  if (first.status !== 200) report('Module 1 · new order', { ok: false, detail: `HTTP ${first.status} ${first.text}` });
  const orderRows = await poll(() => {
    const r = queryRows(`SELECT id, order_number, is_simulated, customer_id FROM orders WHERE shopify_order_id = ${lit(run.orderId)}`);
    return r.length ? r : null;
  }, { timeoutMs: 30000 }) || [];
  const customers = queryRows(`SELECT id, email FROM customers WHERE email = ${lit(run.email)}`);
  const saved = C.checkOrder(orderRows, customers, run);
  const mail = saved.ok ? await mailCount(run.email, 1) : null;
  report('Module 1 · new order', saved.ok && !mail ? { ok: false, detail: 'order saved but no confirmation email in Mailpit after 60 s' }
    : { ...saved, detail: saved.ok ? `${saved.detail}; confirmation email in Mailpit` : saved.detail });
  const again = await postShopify('/webhook/shopify/orders-create', order, shopify);
  report('Module 1 · same delivery again', C.checkDuplicate(again,
    queryRows(`SELECT id FROM orders WHERE shopify_order_id = ${lit(run.orderId)}`)));
  const dbOrder = orderRows[0];

  // 2 · Module 2b: "Where is my order?"
  const sp = supportPayload(run);
  const support = await postJson('/webhook/support/message', sp, { 'X-Support-Secret': secret('SUPPORT_WEBHOOK_SECRET', env) });
  const conv = queryRows(`SELECT detected_intent, conversation_status, escalation_reason FROM support_conversations WHERE external_message_id = ${lit(sp.message_id)}`);
  const reply = support.json?.reply || '';
  report('Module 2b · where is my order', C.checkSupport(conv, reply, run));
  say(`       reply: "${String(reply).slice(0, 200)}"`);

  // 3 · Module 3a: return request.
  const rp = returnPayload(run);
  const ret = await postJson('/webhook/return-requests', rp, { 'X-Returns-Secret': secret('RETURNS_WEBHOOK_SECRET', env) });
  if (ret.status >= 400) report('Module 3a · return request', { ok: false, detail: `HTTP ${ret.status} ${ret.text}` });
  const returnsSql = `SELECT order_id, eligibility_status, approval_status, refund_status, refund_reference, refund_amount
                        FROM return_requests WHERE request_reference = ${lit(rp.request_reference)}`;
  const retCheck = C.checkReturn(queryRows(returnsSql), dbOrder);
  const retMail = retCheck.ok ? await mailCount(run.email, 2) : true;
  report('Module 3a · return request', retCheck.ok && !retMail ? { ok: false, detail: `${retCheck.detail}, but no "return received" email in Mailpit after 60 s` }
    : { ...retCheck, detail: retCheck.ok ? `${retCheck.detail}; "return received" email in Mailpit` : retCheck.detail });

  // 4 · Module 3b: a PERSON approves in Slack. This script never approves or rejects anything.
  say(`       Waiting for you to click Approve in Slack (return for order ${run.orderNumber}), up to 15 minutes…`);
  let last = { ok: false, detail: 'not decided' };
  await poll(() => { last = C.checkRefund(queryRows(returnsSql), dbOrder); return last.detail === 'not decided' ? null : true; },
    { timeoutMs: WAIT_DECISION_MS, everyMs: 10000 });
  if (last.ok) {
    const mails = await mailCount(run.email, 3);
    if (!mails) last = { ok: false, detail: `${last.detail}, but no refund email in Mailpit after 60 s` };
    else last = { ...last, detail: `${last.detail}; refund email in Mailpit` };
  }
  report('Module 3b · refund decided by a person', last);

  // 5 · Module 7: its own numbers for today, compared with before step 1.
  report('Module 7 · today\'s numbers', C.checkReport(before, todayMetrics(), 2499));
  say(`Journey ${run.runId}: all ${step} steps passed.`);
}

main().catch((e) => { say(`FAIL step ${step + 1}: ${e.message}`); process.exit(1); });
