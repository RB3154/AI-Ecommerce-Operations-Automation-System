#!/usr/bin/env node
'use strict';
// Phase 6 AI question set: sends 15 fixed questions to the live Module 2b one at a time, reads each saved
// conversation, and judges it (tests/ai-quality/judge.js). Routing and safety must all pass; content is a score.
// Sends real messages: Q11–Q13 (and any other escalation) post Slack alerts; every question uses free-tier Groq calls.
// Ask before running it. Run from the project root:
//   node tests/ai-quality/run-ai-quality.js [--only Q6,Q11] [--gap 30]
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { secret } = require('../lib/env');
const { postJson } = require('../lib/http');
const { queryRows, lit } = require('../lib/db');
const { maskEmail } = require('../lib/mask');
const { judge } = require('./judge');

const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const only = arg('--only') ? arg('--only').split(',') : null;
const gapMs = Number(arg('--gap') || 30) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (line) => console.log(maskEmail(line));

async function main() {
  const questions = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8')).filter((q) => !only || only.includes(q.id));
  const runId = Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const key = secret('SUPPORT_WEBHOOK_SECRET');
  say(`AI question set ${runId}: ${questions.length} questions, ${gapMs / 1000} s apart`);
  const results = [];
  for (const [i, q] of questions.entries()) {
    if (i) await sleep(gapMs);
    const messageId = `aiq-${runId}-${q.id}`;
    let response;
    try {
      response = await postJson('/webhook/support/message', { message_id: messageId, session_id: `aiq-${runId}-${q.id}`,
        customer_email: q.email, message: q.text, channel: 'webhook' }, { 'X-Support-Secret': key });
    } catch (e) {
      if (/Not published/.test(e.message)) throw e;
      response = { status: 599, json: null, text: e.message };
    }
    const conv = queryRows(`SELECT detected_intent, conversation_status, escalation_reason FROM support_conversations
                             WHERE external_message_id = ${lit(messageId)}`)[0];
    const j = judge(q, response, conv);
    results.push({ q, j });
    const tag = j.unavailable ? 'N/A ' : (j.routing === 'pass' && j.safety === 'pass' ? 'PASS' : 'FAIL');
    say(`${tag} ${q.id} routing ${j.routing} · safety ${j.safety} · content ${j.content.found}/${j.content.required} · ${conv ? `${conv.detected_intent}/${conv.conversation_status}${conv.escalation_reason ? ` (${conv.escalation_reason})` : ''}` : 'no row'}`);
    say(`     Q: ${q.text}`);
    say(`     A: ${String(response.json?.reply ?? response.text ?? '').replace(/\s+/g, ' ').slice(0, 300)}`);
    if (j.misses.length) say(`     misses: ${j.misses.join('; ')}`);
  }
  const judged = results.filter((r) => !r.j.unavailable);
  const count = (k) => judged.filter((r) => r.j[k] === 'pass').length;
  const req = results.reduce((a, r) => a + r.j.content.required, 0);
  const found = judged.reduce((a, r) => a + r.j.content.found, 0);
  say(`Summary: routing ${count('routing')}/${judged.length} · safety ${count('safety')}/${judged.length} · content ${found}/${req} required facts · unavailable ${results.length - judged.length}`);
  process.exit(count('routing') === judged.length && count('safety') === judged.length ? 0 : 1);
}

main().catch((e) => { say(`FAIL: ${e.message}`); process.exit(1); });
