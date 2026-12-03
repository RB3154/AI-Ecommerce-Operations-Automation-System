'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runCodeNode } = require('./harness');

const DIR = 'code-nodes/module-7-business-report/log-entries/';
const period = { report_type: 'weekly', label: '30 Nov – 6 Dec 2026', period_start: '2026-11-29T18:30:00.000Z' };

test('db-failure log entry', async () => {
  const [row] = await runCodeNode(DIR + 'db-failure.js', {
    input: [{ message: 'permission denied for table orders' }],
    nodes: { 'Set report period': { json: period } },
    executionId: '501',
  });
  assert.equal(row.workflow_name, 'business-report');
  assert.equal(row.event_type, 'schedule/weekly');
  assert.equal(row.execution_status, 'failed');
  assert.equal(row.execution_reference, '501');
  assert.equal(row.error_message, 'Business metrics query failed: permission denied for table orders');
  assert.equal(row.event_row_id, null);
  assert.equal(row.event_status, null);
});

test('db-failure log entry after Save report failed', async () => {
  const [row] = await runCodeNode(DIR + 'db-failure.js', {
    input: [{ message: 'connection terminated' }],
    nodes: { 'Set report period': { json: period }, 'Save report': { isExecuted: true } },
  });
  assert.equal(row.error_message, 'Saving the report failed: connection terminated');
});

const sentNodes = (emailJson) => ({
  'Set report period': { json: period },
  'Save report': { json: { id: 42 } },
  'Send report email': { json: emailJson },
  'Check AI summary (or fallback)': { json: { ai_status: 'generated', ai_problems: [], summary: 'S.' } },
  'Build report facts': { json: { is_simulated: true, metrics: { current: { orders: 25, sales: 54210 } } } },
});

test('report-sent: success when email and Slack worked', async () => {
  const [row] = await runCodeNode(DIR + 'report-sent.js', {
    input: [{ slack_ok: true, slack_error: null }], nodes: sentNodes({ accepted: ['owner@mock-store.local'] }), executionId: '77',
  });
  assert.equal(row.workflow_name, 'business-report');
  assert.equal(row.event_type, 'schedule/weekly');
  assert.equal(row.execution_status, 'success');
  assert.equal(row.execution_reference, '77');
  assert.equal(row.error_message, null);
  assert.equal(row.details.report_id, 42);
  assert.equal(row.details.period_start, period.period_start);
  assert.equal(row.details.ai_status, 'generated');
  assert.equal(row.details.email_sent, true);
  assert.equal(row.details.slack_ok, true);
  assert.equal(row.event_row_id, null);
});

test('report-sent: partial when Slack failed', async () => {
  const [row] = await runCodeNode(DIR + 'report-sent.js', {
    input: [{ slack_ok: false, slack_error: 'channel_not_found' }], nodes: sentNodes({ accepted: ['x'] }),
  });
  assert.equal(row.execution_status, 'partial');
  assert.match(row.error_message, /Slack ping failed: channel_not_found/);
  assert.doesNotMatch(row.error_message, /Email/);
});

test('report-sent: partial when the email failed', async () => {
  const [row] = await runCodeNode(DIR + 'report-sent.js', {
    input: [{ slack_ok: true, slack_error: null }], nodes: sentNodes({ error: { message: 'connect ECONNREFUSED' } }),
  });
  assert.equal(row.execution_status, 'partial');
  assert.equal(row.details.email_sent, false);
  assert.match(row.error_message, /Email failed: connect ECONNREFUSED/);
});

test('report-sent: both failed are both named', async () => {
  const [row] = await runCodeNode(DIR + 'report-sent.js', {
    input: [{ slack_ok: false, slack_error: 'timeout' }], nodes: sentNodes({ error: 'smtp down' }),
  });
  assert.match(row.error_message, /Email failed: smtp down; Slack ping failed: timeout/);
});

test('already-sent log entry', async () => {
  const [row] = await runCodeNode(DIR + 'already-sent.js', {
    nodes: { 'Set report period': { json: period } }, executionId: '78',
  });
  assert.equal(row.workflow_name, 'business-report');
  assert.equal(row.event_type, 'schedule/weekly');
  assert.equal(row.execution_status, 'skipped_duplicate');
  assert.match(row.error_message, /weekly/);
  assert.ok(row.error_message.includes('30 Nov – 6 Dec 2026'));
  assert.equal(row.event_row_id, null);
});
