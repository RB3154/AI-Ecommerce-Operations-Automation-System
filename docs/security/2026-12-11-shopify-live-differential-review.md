# Differential security review: Shopify live store, Phase A

Date: 2026-12-11 · Baseline: `16925db` (HEAD) · Change set: uncommitted working tree · Tool: Trail of Bits
`differential-review` 1.1.4 (+ Anthropic Security Guidance hooks during implementation).

## Executive summary

| Severity | Count |
|---|---|
| 🔴 Critical | 0 |
| 🟠 High | 0 |
| 🟡 Medium | 1 |
| 🟢 Low | 2 |
| ℹ️ Informational | 5 |

**Overall risk:** Low to Medium. The tunnel is only up during demos, the URL is random, and every request must pass the gate
(3 exact paths, POST only) and then the Guard's HMAC check.
**Recommendation:** CONDITIONAL. Fix F-1 before the next live demo; F-2 and F-3 are cheap hardening.

**Key metrics**
- Files analysed: 17/17 (all code and config; docs read for accuracy only).
- Removed lines: 3, all signature/export changes (`postShopify` became `async` and guarded, `env.js` export list, one
  `.env.example` comment). No security control was removed.
- Blast radius: `postShopify` has 4 callers (journey, busy-check, lib tests); all mock senders go through it or
  `send_webhook.py`, and both now refuse to run while `APP_MODE=live`.
- Test gaps: `scripts/shopify-demo.js` (start/stop/selfCheck orchestration) has no unit tests. It was exercised live
  (3 starts, 1 stop, status) on 2026-12-11.

## Changed files and risk

| File | Risk | Why |
|---|---|---|
| `infra/webhook-gate/nginx.conf` | HIGH | Public entry point (access control) |
| `docker-compose.yml` (webhook-gate, cloudflared) | HIGH | New externally reachable services |
| `scripts/lib/shopify-admin.js` | HIGH | Sends the client secret; external calls |
| `scripts/shopify-demo.js` | HIGH | Orchestrates exposure; secret checks |
| `scripts/lib/shopify-live.js` | MEDIUM | Subscription plan, secret rule, redaction |
| `tests/lib/env.js`, `tests/lib/http.js`, `tests/send_webhook.py` | MEDIUM | New live-mode refusal |
| `tests/shopify-live/*`, `tests/lib/lib.test.js` | LOW | Tests |
| `.env.example`, docs, README | LOW | Documentation |

## Findings

### F-1 🟡 Medium: `start` checks the secret in `.env`, not the one the running n8n uses
- **Where:** `scripts/shopify-demo.js:109-113` (`liveSecretProblem(env)` only reads `.env`); n8n gets
  `SHOPIFY_WEBHOOK_SECRET` from `docker-compose.yml:72` when the container is *created*.
- **Scenario:** a user fills in `.env` (replacing `change-me` with the client secret) but doesn't recreate n8n, then runs
  `start`. The check passes, but the Guard still verifies with `change-me`, a value published in `.env.example` on
  GitHub. Anyone who learns the tunnel URL can then sign a forged `orders/create` with `change-me`. It would be saved as a
  real order (`is_simulated = false`), with an email to an address the attacker chooses and a Slack post. The self-check
  can't catch this: an unsigned POST is still refused (401).
- **Impact:** fake "real" orders and outbound email while the tunnel is up. No money moves (refunds always need a person).
  Exploitability is limited by the random URL and the short demo windows.
- **Evidence it wasn't hit today:** real Shopify deliveries were accepted (runs 881, 886), so the running secret equalled
  the client secret.
- **Fix (proposed):** in `start`, read the container's value (`docker compose exec -T n8n printenv SHOPIFY_WEBHOOK_SECRET`)
  into memory only and refuse with "restart n8n" unless it equals `.env`'s. Never print it. Add a unit test for the
  comparison helper. (This was the deferred minor in the ledger; it's raised to Medium here.)

### F-2 🟢 Low: no rate limit at the gate
- **Where:** `infra/webhook-gate/nginx.conf` (no `limit_req`).
- **Scenario:** someone who finds the URL floods `POST /webhook/shopify/orders-create`. Each request starts an n8n run
  and writes an `automation_logs` "failed" row (Guard 401). No Slack alerts, by design.
- **Fix (proposed):** `limit_req_zone $binary_remote_addr zone=hooks:1m rate=10r/s;` plus `limit_req zone=hooks burst=20
  nodelay;` on the 3 locations. Behind cloudflared every request shares one source IP, so this works as a global cap.
  Shopify retries on 429/5xx, so real deliveries recover.

### F-3 🟢 Low: cloudflared sits on the shared Compose network
- **Where:** `docker-compose.yml` (cloudflared has no `networks:`, so it's on the default network with postgres, qdrant,
  ollama, mailpit and n8n).
- **Scenario:** only matters if the cloudflared binary itself were compromised (supply chain). It could then reach
  postgres:5432 and the n8n editor directly, bypassing the gate. A quick tunnel has a single ingress (`--url`), so
  Cloudflare's edge can't redirect it.
- **Fix (proposed):** add a `tunnel` network. cloudflared joins only `tunnel`; webhook-gate joins `tunnel` + default. Only
  the two tunnel containers need restarting; n8n is untouched.

### Informational
- **I-1 Path tricks: checked, no issue.** `location =` matches on nginx's normalised `$uri` (percent-decoded, dot
  segments resolved, slashes merged), so `..`, `%2F`, `%6F` and trailing-slash variants either match exactly one allowed
  path or get 404. `/webhook-test/...`, `/rest/*`, `/` and the other webhooks are denied. 12/12 probes passed
  (`tests/shopify-live/gate-check.js`, 2026-12-11).
- **I-2 X-Forwarded-For is client-appendable:** a false positive here. n8n doesn't set `N8N_PROXY_HOPS`, so it ignores
  XFF, and the Guard doesn't use the IP.
- **I-3 `listSubscriptions` reads only the first 100** (no pagination). Subscriptions are app-scoped and we create at
  most 3, so this is fine. Note it if the app grows.
- **I-4 Interrupted `start` (Ctrl+C):** the tunnel and subscription stay up until `stop` runs. Both stay protected by the
  gate and HMAC. The runbook says to always run `stop`.
- **I-5 nginx master runs as root** (official image). This is mitigated by `read_only`, `no-new-privileges`, no
  published port, and the gate being reachable only through the tunnel. `nginxinc/nginx-unprivileged` or `cap_drop` would
  harden it further.

## Verified controls (no finding)
- **Secret handling:** the shop domain must match `*.myshopify.com` before the client secret is sent. Token and
  Admin errors are redacted (secret, client ID, token). The token-error body isn't echoed. `.env` values are never printed.
- **Subscriptions:** `planSubscriptions` deletes only `https://*.trycloudflare.com` URLs; others are listed as "not ours,
  left alone". It's idempotent: an equal topic+URL is kept, duplicates are deleted.
- **Self-check:** DNS via 1.1.1.1, but TLS is still verified (SNI + Host = the tunnel name; default
  `rejectUnauthorized`).
- **Live/mock separation:** both mock senders refuse while `APP_MODE=live` (process env wins). Mode mismatch between
  `.env` and n8n is warned about.
- **Images:** both pinned by digest. The supply-chain auditor doesn't cover Docker images; Docker Hub provenance was
  recorded in the plan ledger.
- **Shopify GraphQL:** all 3 operations validated against Admin 2026-10 with the Shopify AI Toolkit validator.

## Remaining risks
- The tunnel URL is a bearer-style secret while it's up. Anyone who sees it can send requests, which then face the gate
  and HMAC.
- Groq received the first name in the AI note prompt for order #1001 (a real person). It can't be recalled; the project
  rule to use fake names was reinforced.
- `shopify-demo.js` orchestration has no unit tests.

## Remediation (approved by the user 2026-12-11, applied and verified the same day)

| Finding | Change | Verification (actually run) |
|---|---|---|
| F-1 | `runningSecretProblem()` in `scripts/lib/shopify-live.js`; `start` reads the running n8n's `SHOPIFY_WEBHOOK_SECRET` (memory only, never printed) and refuses unless it equals `.env` (or n8n is down / has none) | New unit test RED (18 pass, 1 fail) → GREEN; against the real running n8n: match = true, no problem; stale value → "restart n8n" message without echoing either secret |
| F-2 | `limit_req_zone ... rate=10r/s` + `limit_req burst=20 nodelay` (status 429) on the 3 allowed locations | `nginx -t` OK; 40 rapid POSTs at a throwaway gate (upstream pointed at nothing, so n8n untouched): 21 passed, 19 → 429 |
| F-3 | New `tunnel` network: cloudflared on `tunnel` only, webhook-gate on `default` + `tunnel` | `docker compose config`: cloudflared [tunnel], gate [default, tunnel], n8n/postgres [default]; a container on `tunnel` can't resolve postgres, n8n, qdrant or mailpit; gate-check 12/12 PASS with the gate on both networks |

Full unit suite after the fixes: **619/619 pass**. Not run: a live `start` (it would open the public tunnel; next live
demo will exercise the F-1 check end to end). F-2/F-3 left as fixed; I-1…I-5 unchanged (informational).
