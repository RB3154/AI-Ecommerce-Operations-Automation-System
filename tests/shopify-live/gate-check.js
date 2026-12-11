#!/usr/bin/env node
'use strict';
// Shopify live demo: checks the running webhook-gate container lets through ONLY the three Shopify paths (POST).
// Run: node tests/shopify-live/gate-check.js   (needs: docker compose --profile tunnel up -d --no-deps webhook-gate)
// Requests are made from inside the n8n container (same Docker network the tunnel uses) with Node's raw http module,
// so paths like "/../" are sent exactly as written and response headers (X-Gate) can be read. No port is published.
// The allowed path gets an UNSIGNED body: the Guard answers 401 and stores nothing.
const { execFileSync } = require('node:child_process');
const { ROOT } = require('../lib/env');

const ORDERS = '/webhook/shopify/orders-create';

// Runs inside n8n: one request through the gate, prints { status, gate } (gate = the gate itself answered, X-Gate: denied).
const PROBE = `
const http = require('http');
const [method, path, big] = JSON.parse(process.argv[1]);
const data = big ? 'x'.repeat(2000000) : (method === 'POST' ? '{}' : '');
const req = http.request({ host: 'webhook-gate', port: 8080, method, path, headers: {
  'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data),
  'X-Shopify-Topic': 'orders/create', 'X-Shopify-Webhook-Id': 'gate-check-unsigned' } }, (res) => {
  res.resume();
  res.on('end', () => console.log(JSON.stringify({ status: res.statusCode, gate: res.headers['x-gate'] === 'denied' })));
});
req.on('error', (e) => console.log(JSON.stringify({ status: null, error: e.code || e.message })));
req.end(data);`;

function send(method, path, { big = false } = {}) {
  const out = execFileSync('docker', ['compose', 'exec', '-T', 'n8n', 'node', '-e', PROBE, JSON.stringify([method, path, big])],
    { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out.trim().split('\n').pop());
}

const reachesOrders = (r) => r.status === 401 && !r.gate;           // the Guard (n8n) refused the unsigned body
const gate404 = (r) => r.status === 404 && r.gate;

const CASES = [
  ['POST orders-create (unsigned) reaches n8n, Guard says 401', 'POST', ORDERS, reachesOrders],
  ['POST orders-create?x=1 reaches n8n', 'POST', `${ORDERS}?x=1`, reachesOrders],
  ['POST %6Frders-create is decoded to the same orders path only', 'POST', '/webhook/shopify/%6Frders-create', reachesOrders],
  ['GET orders-create blocked', 'GET', ORDERS, gate404],
  ['POST orders-create/ (trailing slash) blocked', 'POST', `${ORDERS}/`, gate404],
  ['POST ../../rest/login blocked', 'POST', '/webhook/shopify/../../rest/login', gate404],
  ['POST /webhook-test/shopify/orders-create blocked', 'POST', '/webhook-test/shopify/orders-create', gate404],
  ['GET / (editor) blocked', 'GET', '/', gate404],
  ['GET /rest/settings blocked', 'GET', '/rest/settings', gate404],
  ['POST /webhook/support/message blocked', 'POST', '/webhook/support/message', gate404],
  ['POST /webhook/refund/decision blocked', 'POST', '/webhook/refund/decision', gate404],
  ['POST 2 MB body refused with 413', 'POST', ORDERS, (r) => r.status === 413, { big: true }],
];

let failed = 0;
for (const [name, method, path, ok, opts] of CASES) {
  const r = send(method, path, opts);
  const pass = ok(r);
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (HTTP ${r.status}${r.gate ? ', X-Gate: denied' : ''}${r.error ? `, ${r.error}` : ''})`);
}
console.log(`\n${CASES.length - failed}/${CASES.length} passed`);
process.exitCode = failed ? 1 : 0;
