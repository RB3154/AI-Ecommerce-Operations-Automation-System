#!/usr/bin/env node
'use strict';
// Shopify live demo: start / stop / status of the public tunnel to the three Shopify webhooks.
//
//   node scripts/shopify-demo.js start [--topics orders/create,inventory_levels/update,checkouts/create]
//   node scripts/shopify-demo.js stop
//   node scripts/shopify-demo.js status
//
// start: starts webhook-gate + cloudflared (Compose profile "tunnel"), reads the quick-tunnel URL, points exactly one
//        Shopify webhook subscription per topic at it (old tunnel subscriptions are deleted), then checks through the
//        tunnel that the editor is NOT reachable (404 from the gate) and an unsigned order IS refused (401 from the Guard).
// stop:  deletes our tunnel subscriptions in Shopify, then stops both containers.
// Reads SHOPIFY_STORE_DOMAIN / SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET / APP_MODE from .env at runtime and never
// prints them. Design: docs/superpowers/specs/2026-12-11-shopify-live-store-design.md
const { execFileSync } = require('node:child_process');
const dns = require('node:dns').promises;
const https = require('node:https');
const { readEnv, secret, ROOT } = require('../tests/lib/env');
const L = require('./lib/shopify-live');
const { createAdmin } = require('./lib/shopify-admin');

const TUNNEL = ['compose', '--profile', 'tunnel'];

const docker = (args, opts = {}) => execFileSync('docker', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
const tryDocker = (args) => { try { return docker(args).trim(); } catch { return null; } };

function containerMode() {
  return tryDocker(['compose', 'exec', '-T', 'n8n', 'printenv', 'APP_MODE']) ?? 'not running';
}
const tunnelLog = async () => tryDocker([...TUNNEL, 'logs', '--no-color', 'cloudflared']) || '';
const running = (svc) => Boolean(tryDocker([...TUNNEL, 'ps', '--status', 'running', '-q', svc]));

function adminFromEnv(env) {
  return createAdmin({
    shopDomain: secret('SHOPIFY_STORE_DOMAIN', env),
    clientId: secret('SHOPIFY_CLIENT_ID', env),
    clientSecret: secret('SHOPIFY_CLIENT_SECRET', env),
  });
}

async function applyPlan(admin, desired) {
  const existing = await admin.listSubscriptions();
  const plan = L.planSubscriptions(existing, desired);
  for (const id of plan.toDelete) await admin.deleteSubscription(id);
  for (const d of plan.toCreate) await admin.createSubscription(d.topic, d.url);
  return plan;
}

// Some networks' DNS servers do not resolve *.trycloudflare.com (seen 2026-12-11: local resolver said NXDOMAIN while
// 1.1.1.1 answered). Shopify uses its own DNS, so only this self-check is affected: it looks the name up via
// Cloudflare's resolver and connects to that IP, still sending the real name (SNI + Host), so TLS is verified normally.
async function resolveTunnelIp(hostname) {
  const r = new dns.Resolver();
  r.setServers(['1.1.1.1', '1.0.0.1']);
  const ips = await r.resolve4(hostname);
  return ips[0];
}

function httpsVia(ip, url, { method = 'GET', body = '', headers = {} } = {}) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request({ host: ip, servername: u.hostname, port: 443, method, path: u.pathname + u.search,
      headers: { Host: u.hostname, 'Content-Length': Buffer.byteLength(body), ...headers }, timeout: 15000 }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, gate: res.headers['x-gate'] === 'denied' }));
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    req.end(body);
  });
}

async function selfCheck(tunnelUrl) {
  const host = new URL(tunnelUrl).hostname;
  // A brand-new quick tunnel can take a few seconds to answer.
  const retry = async (what, fn) => {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) {
        if (i >= 9) throw new Error(`Self-check could not ${what}: ${e.code || e.message}`);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  };
  const ip = await retry(`resolve ${host} via 1.1.1.1`, () => resolveTunnelIp(host));
  const results = [];
  const editor = await retry('reach the tunnel', () => httpsVia(ip, `${tunnelUrl}/`));
  results.push({ check: 'GET / (editor) blocked by the gate', ok: editor.status === 404 && editor.gate, got: editor.status });
  const unsigned = await retry('reach the tunnel', () => httpsVia(ip, L.webhookUrl(tunnelUrl, 'orders/create'), { method: 'POST', body: '{}',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Topic': 'orders/create', 'X-Shopify-Webhook-Id': 'self-check-unsigned' } }));
  results.push({ check: 'unsigned POST to orders-create refused by the Guard', ok: unsigned.status === 401, got: unsigned.status });
  return results;
}

async function stopAll(env, { quiet = false } = {}) {
  let plan = null;
  try {
    plan = await applyPlan(adminFromEnv(env), []);
  } catch (e) {
    if (!quiet) console.error(`Could not clean up Shopify subscriptions: ${e.message}`);
  }
  tryDocker([...TUNNEL, 'stop', 'cloudflared', 'webhook-gate']);
  return plan;
}

async function start(args) {
  const env = readEnv();
  const i = args.indexOf('--topics');
  const topics = L.parseTopics(i >= 0 ? args[i + 1] : undefined);
  const admin = adminFromEnv(env);                       // fails early if .env values are missing
  const secretProblem = L.liveSecretProblem(env);
  if (secretProblem) throw new Error(`Not starting the tunnel: ${secretProblem}`);
  // F-1: compare with the secret the running Guard really uses. Held in memory only, never printed.
  // exec fails (null) when n8n is down; an unset variable makes printenv exit 1, so check the container is up to tell them apart.
  const runningSecret = tryDocker(['compose', 'exec', '-T', 'n8n', 'printenv', 'SHOPIFY_WEBHOOK_SECRET'])
    ?? (tryDocker(['compose', 'ps', '--status', 'running', '-q', 'n8n']) ? '' : null);
  const runningProblem = L.runningSecretProblem(env.SHOPIFY_WEBHOOK_SECRET, runningSecret);
  if (runningProblem) throw new Error(`Not starting the tunnel: ${runningProblem}`);
  const warn = L.modeWarning(env.APP_MODE, containerMode());
  if (warn) console.warn(`WARNING: ${warn}`);

  console.log('Starting webhook-gate + cloudflared ...');
  // --force-recreate: a reused container keeps the previous run's log (and its dead tunnel URL). Both are stateless.
  docker([...TUNNEL, 'up', '-d', '--no-deps', '--force-recreate', 'webhook-gate', 'cloudflared']);
  try {
    const tunnelUrl = await L.waitForTunnelUrl(tunnelLog);
    const desired = topics.map((t) => ({ topic: L.TOPICS[t].gql, url: L.webhookUrl(tunnelUrl, t) }));
    const plan = await applyPlan(admin, desired);
    const checks = await selfCheck(tunnelUrl);
    console.log(`\nTunnel: ${tunnelUrl}`);
    for (const t of topics) console.log(`  ${t} -> ${L.webhookUrl(tunnelUrl, t)}`);
    console.log(`Subscriptions: kept ${plan.keep.length}, created ${plan.toCreate.length}, deleted ${plan.toDelete.length}`);
    for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.check} (HTTP ${c.got})`);
    if (checks.some((c) => !c.ok)) throw new Error('Self-check failed: stopping the tunnel');
    console.log(`\nn8n APP_MODE: ${containerMode()}. Place a test order in the dev store now. Stop with: node scripts/shopify-demo.js stop`);
  } catch (e) {
    console.error(`\n${L.redact(e.message, [env.SHOPIFY_CLIENT_ID, env.SHOPIFY_CLIENT_SECRET])}`);
    console.error('Stopping the tunnel and removing its subscriptions ...');
    await stopAll(env, { quiet: true });
    process.exitCode = 1;
  }
}

async function stop() {
  const env = readEnv();
  const plan = await stopAll(env);
  console.log(`Tunnel stopped.${plan ? ` Deleted ${plan.toDelete.length} Shopify subscription(s).` : ''}`);
}

async function status() {
  const env = readEnv();
  const admin = adminFromEnv(env);
  console.log(`APP_MODE: .env=${env.APP_MODE || 'mock'}, n8n=${containerMode()}`);
  const warn = L.modeWarning(env.APP_MODE, containerMode());
  if (warn) console.warn(`WARNING: ${warn}`);
  console.log(`webhook-gate: ${running('webhook-gate') ? 'running' : 'stopped'}, cloudflared: ${running('cloudflared') ? 'running' : 'stopped'}`);
  const url = running('cloudflared') ? L.findTunnelUrl(await tunnelLog()) : null;
  console.log(`Tunnel URL: ${url || '-'}`);
  const subs = await admin.listSubscriptions();
  console.log(subs.length ? 'Shopify subscriptions:' : 'Shopify subscriptions: none');
  for (const s of subs) console.log(`  ${s.topic} -> ${s.url}${L.isTunnelUrl(s.url) ? '' : '  (not ours, left alone)'}`);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const run = { start, stop, status }[cmd];
  if (!run) {
    console.error('Usage: node scripts/shopify-demo.js start [--topics a,b] | stop | status');
    process.exitCode = 2;
    return;
  }
  await run(args);
}

main().catch((e) => {
  const env = readEnv();
  console.error(L.redact(e.message, [env.SHOPIFY_CLIENT_ID, env.SHOPIFY_CLIENT_SECRET]));
  process.exitCode = 1;
});
