'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const FILE = 'code-nodes/module-7-business-report/01-set-report-period.js';
const run = (stubs) => runCodeNode(FILE, stubs).then((o) => o[0]);
const notWeekly = { 'Every Monday at 09:30': { isExecuted: false } };

test('daily at 09:15 IST 3 Dec', async () => {
  const p = await run({ now: new Date('2026-12-03T03:45:00Z'), nodes: notWeekly });
  assert.equal(p.report_type, 'daily');
  assert.equal(p.period_start, '2026-12-01T18:30:00.000Z');
  assert.equal(p.period_end, '2026-12-02T18:30:00.000Z');
  assert.equal(p.prev_start, '2026-11-30T18:30:00.000Z');
  assert.equal(p.prev_end, '2026-12-01T18:30:00.000Z');
  assert.equal(p.label, '2 Dec 2026');
});

test('period: 00:05 IST reports previous day', async () => {
  const p = await run({ now: new Date('2026-12-02T18:35:00Z'), nodes: notWeekly });
  assert.equal(p.period_start, '2026-12-01T18:30:00.000Z');
  assert.equal(p.period_end, '2026-12-02T18:30:00.000Z');
});

test('weekly on Monday 7 Dec', async () => {
  const p = await run({ now: new Date('2026-12-07T04:00:00Z'), nodes: { 'Every Monday at 09:30': { isExecuted: true } } });
  assert.equal(p.report_type, 'weekly');
  assert.equal(p.period_start, '2026-11-29T18:30:00.000Z');
  assert.equal(p.period_end, '2026-12-06T18:30:00.000Z');
  assert.equal(p.prev_start, '2026-11-22T18:30:00.000Z');
  assert.equal(p.prev_end, '2026-11-29T18:30:00.000Z');
  assert.equal(p.label, '30 Nov – 6 Dec 2026');
});

test('env override: weekly week containing 18 Nov', async () => {
  const p = await run({ now: new Date('2026-12-03T03:45:00Z'), env: { REPORT_TYPE: 'weekly', REPORT_DATE: '2026-11-18' } });
  assert.equal(p.report_type, 'weekly');
  assert.equal(p.period_start, '2026-11-15T18:30:00.000Z');
  assert.equal(p.period_end, '2026-11-22T18:30:00.000Z');
});

test('env override: daily on 18 Nov', async () => {
  const p = await run({ now: new Date('2026-12-03T03:45:00Z'), env: { REPORT_TYPE: 'daily', REPORT_DATE: '2026-11-18' } });
  assert.equal(p.report_type, 'daily');
  assert.equal(p.period_start, '2026-11-17T18:30:00.000Z');
  assert.equal(p.period_end, '2026-11-18T18:30:00.000Z');
  assert.equal(p.label, '18 Nov 2026');
});

test('manual run with no env defaults to daily', async () => {
  const p = await run({ now: new Date('2026-12-03T03:45:00Z') });
  assert.equal(p.report_type, 'daily');
});

test('bad REPORT_DATE throws', async () => {
  await assert.rejects(run({ now: new Date('2026-12-03T03:45:00Z'), env: { REPORT_DATE: '18-11-2026' } }), /REPORT_DATE/);
});
