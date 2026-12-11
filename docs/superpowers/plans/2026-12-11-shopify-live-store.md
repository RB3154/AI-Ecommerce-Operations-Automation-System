# Shopify Live Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a real order from a Shopify development store reach the unchanged Module 1 workflow through a demo-only Cloudflare quick tunnel and a path-filtering gate (Phase A), with Phases B (6a inventory) and C (4a checkouts) outlined.

**Architecture:** Two new Docker services behind the Compose profile `tunnel`: `cloudflared` (quick tunnel, no account) → `webhook-gate` (nginx, allows only the three Shopify webhook paths, POST only) → `n8n:5678`. A host-side Node script `scripts/shopify-demo.js` starts and stops the tunnel, gets a Shopify Admin token (client credentials grant) and keeps exactly one webhook subscription per enabled topic pointing at the current tunnel URL. Workflows are not changed; `APP_MODE=live` remains the switch.

**Tech Stack:** Docker Compose, nginx (alpine, pinned), cloudflare/cloudflared (pinned), Node 24 built-ins (`fetch`, `crypto`, `child_process`, `node:test`), Shopify Admin GraphQL API (pinned version), existing n8n workflows.

**Spec:** `docs/superpowers/specs/2026-12-11-shopify-live-store-design.md`

## Global Constraints

- No new npm or pip dependencies. Node built-ins only.
- No git staging or commits: the user makes one commit at the end. Every "Commit" step in this plan is replaced by "leave changes unstaged".
- Never open, print or log `.env`. Scripts read it at runtime through `tests/lib/env.js` (`readEnv`, `secret`); no value read from it is ever printed, including in error messages.
- Before each of these, ask the user and wait: starting containers, restarting n8n, changing `APP_MODE`, running workflows, Shopify API writes on the first run.
- Images pinned by exact version tag (nginx alpine, cloudflare/cloudflared). Check the current stable tags at build time.
- Exposed surface: exactly `POST /webhook/shopify/orders-create`, `POST /webhook/shopify/inventory-levels-update`, `POST /webhook/shopify/checkouts-create`. Everything else returns 404.
- New services have **no published ports** and run only with `--profile tunnel`; `docker compose up -d` without the profile must start exactly the services it starts today.
- Phase A registers only `orders/create`. Topics are chosen by flag.
- Real-vs-simulated stays honest: while `APP_MODE=live`, the mock senders refuse to send.
- Unit test command (README) gains `tests/shopify-live/*.test.js`.
- Security tools for this work: Trail of Bits `supply-chain-risk-auditor` (two images), `insecure-defaults` (Compose + nginx), `differential-review` before Phase A counts as complete, plus Security Guidance. No Semgrep.
- Teaching workflow (CLAUDE.md) after Phase A: story, plain explanation, flowchart artifact `artifacts/shopify-live-phase-a.html` + `artifacts/index.md` row, explain-back, quiz, then `manual test cases/MODULE-LIVE-EDITOR-TESTS.md`.

## Review Focus

1. **Path tricks on the gate:** `/webhook/shopify/orders-create/`, `…/orders-create?x=1`, `/webhook/shopify/../../rest/login`, `/webhook-test/shopify/orders-create`, `HEAD`/`GET` on the allowed path: only the exact POST path may reach n8n (a query string on the exact path is allowed; everything else 404). Tested in Task 1's gate check.
2. **Tunnel URL never appears** (Cloudflare rate limit, no network): `start` stops after the timeout with a plain message, registers nothing, stops the containers and exits non-zero. Tested in Task 4 (`waitForTunnelUrl` timeout).
3. **Wrong Shopify credentials or app not installed:** the token request fails → the message names the store domain and HTTP status, never the client ID/secret/token; exit non-zero; tunnel stopped. Tested in Task 3 (`redact` + error test).
4. **Running `start` twice, or after a crash without `stop`:** still exactly one subscription per enabled topic, old trycloudflare ones deleted, other apps' or non-tunnel subscriptions untouched. Tested in Task 2 (`planSubscriptions`).
5. **APP_MODE mismatch:** `.env` says live but n8n was not restarted (container still mock), or the reverse: `status` and `start` show both values and `start` warns loudly when the container is not `live`. Tested in Task 4 (`modeWarning`).

---

## File structure

| File | Responsibility |
|---|---|
| `infra/webhook-gate/nginx.conf` (create) | The allow-list gate |
| `docker-compose.yml` (modify) | `webhook-gate` + `cloudflared` under profile `tunnel` |
| `scripts/lib/shopify-live.js` (create) | Pure helpers: topics table, URL parsing, subscription planning, redaction, mode warning |
| `scripts/lib/shopify-admin.js` (create) | Shopify HTTP: token, list/create/delete subscriptions (fetch injectable for tests) |
| `scripts/shopify-demo.js` (create) | CLI `start [--topics …] / stop / status` |
| `tests/shopify-live/live-lib.test.js` (create) | Unit tests for `shopify-live.js` |
| `tests/shopify-live/admin.test.js` (create) | Unit tests for `shopify-admin.js` with a fake fetch |
| `tests/shopify-live/gate-check.js` (create) | Runs against the running gate container (not a unit test) |
| `tests/lib/http.js`, `tests/send_webhook.py` (modify) | Refuse to send when `APP_MODE=live` |
| `tests/lib/lib.test.js` (modify) | Test for the refusal |
| `.env.example`, `docs/shopify-live-setup.md` (create), `docs/architecture.md`, `docs/setup-guide.md`, `README.md` (modify) | Docs |

---

### Task 1: Webhook gate + tunnel services

**Files:**
- Create: `infra/webhook-gate/nginx.conf`
- Modify: `docker-compose.yml` (two services after `ollama`, profile `tunnel`)
- Test: `tests/shopify-live/gate-check.js`

**Interfaces:**
- Produces: service `webhook-gate` listening on `8080` inside network `default` (same network as n8n); service `cloudflared` with command `tunnel --no-autoupdate --url http://webhook-gate:8080`. Later tasks read the tunnel URL with `docker compose --profile tunnel logs cloudflared`.

- [ ] **Step 1: Supply-chain check** of `nginx:<pinned>-alpine` and `cloudflare/cloudflared:<pinned>` with `supply-chain-risk-auditor` (official publishers, recent release, known CVEs). Record the result in the report.

- [ ] **Step 2: Write `gate-check.js`** (run with `node tests/shopify-live/gate-check.js`). It runs `docker compose --profile tunnel exec -T webhook-gate wget -S -O- …` (busybox wget inside the gate container, so no port is needed). Cases and expected status:

| Request | Expected |
|---|---|
| `POST /webhook/shopify/orders-create` unsigned `{}` | **401** (Guard answered, so it reached n8n). If the workflow is unpublished: 404 *from n8n* with n8n's JSON body, which still counts as "reached" |
| `POST /webhook/shopify/orders-create?x=1` | reaches n8n (same as above) |
| `GET /webhook/shopify/orders-create` | 404 from the gate |
| `POST /webhook/shopify/orders-create/` | 404 from the gate |
| `POST /webhook/shopify/%6Frders-create` | nginx decodes it to the orders path: reaches the **orders** webhook (401), never any other endpoint |
| `POST /webhook/shopify/../../rest/login` | 404 from the gate |
| `POST /webhook-test/shopify/orders-create` | 404 from the gate |
| `GET /`, `GET /rest/settings`, `POST /webhook/support/ask` | 404 from the gate |
| `POST` body of 2 MB to the allowed path | 413 |

Tell gate and n8n 404s apart with a response header the gate adds only on its own 404s: `X-Gate: denied`.
Run the wget with `--post-data` and a fixed `X-Shopify-Topic` header. Print a pass/fail table and exit 1 on any failure.

- [ ] **Step 3: Write `infra/webhook-gate/nginx.conf`.** One `server` on `listen 8080`, `server_tokens off`, `client_max_body_size 1m`, access log format without `$request_uri` query (`$uri` only). Three `location =` blocks for the allowed paths: `if ($request_method != POST) { return 404; }`, then `proxy_pass http://n8n:5678;` with `proxy_request_buffering on`, `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for`, timeouts 30 s. Default `location /` → `add_header X-Gate denied always; return 404;` (also on the method-denied 404). Don't change the body or the `X-Shopify-*` headers.

- [ ] **Step 4: Add both services to `docker-compose.yml`** with `profiles: ["tunnel"]`, `restart: "no"`, no `ports:`, `read_only: true` + `tmpfs` for nginx's cache/run dirs, `security_opt: ["no-new-privileges:true"]`, `depends_on: n8n` (gate) and `webhook-gate` (cloudflared), and a short comment per service explaining why it exists. Mount the conf at `/etc/nginx/conf.d/default.conf:ro`.

- [ ] **Step 5: Verify Compose without the profile is unchanged:** `docker compose config --services` → the same list as today (no `webhook-gate`, `cloudflared`). `docker compose --profile tunnel config --services` → both added. `docker compose --profile tunnel config` parses.

- [ ] **Step 6: `insecure-defaults` review** of the two new services and `nginx.conf`; fix findings.

- [ ] **Step 7: Ask the user, then start the gate only:** `docker compose --profile tunnel up -d webhook-gate` (n8n is not restarted). Run `node tests/shopify-live/gate-check.js`. Expected: all rows pass. Then `docker compose --profile tunnel stop webhook-gate`.

- [ ] **Step 8:** Leave changes unstaged.

---

### Task 2: Pure helpers (`scripts/lib/shopify-live.js`)

**Files:**
- Create: `scripts/lib/shopify-live.js`
- Test: `tests/shopify-live/live-lib.test.js`

**Interfaces (Produces):**
- `TOPICS`: `{ 'orders/create': { gql: 'ORDERS_CREATE', path: 'shopify/orders-create' }, 'inventory_levels/update': { gql: 'INVENTORY_LEVELS_UPDATE', path: 'shopify/inventory-levels-update' }, 'checkouts/create': { gql: 'CHECKOUTS_CREATE', path: 'shopify/checkouts-create' } }`
- `parseTopics(arg: string|undefined) -> string[]`: default `['orders/create']`; comma list; unknown topic throws `Unknown topic "x"`.
- `findTunnelUrl(logText: string) -> string|null`: last `https://<sub>.trycloudflare.com` in the log (no trailing slash).
- `webhookUrl(tunnelUrl: string, topic: string) -> string`: `${tunnelUrl}/webhook/${TOPICS[topic].path}`.
- `isTunnelUrl(url: string) -> boolean`: https and host ends with `.trycloudflare.com`.
- `planSubscriptions(existing: {id, topic, url}[], desired: {topic, url}[]) -> { toDelete: id[], toCreate: {topic,url}[], keep: id[] }` (topic in GraphQL form).
- `redact(text: string, secrets: string[]) -> string`: every non-empty secret replaced by `[redacted]`.
- `modeWarning(envMode: string|undefined, containerMode: string|undefined) -> string|null`

- [ ] **Step 1: Write the failing tests:**
  - `parseTopics()` → `['orders/create']`; `parseTopics('orders/create,inventory_levels/update')` → both; `parseTopics('orders/paid')` throws `/Unknown topic "orders\/paid"/`.
  - `findTunnelUrl` on a log with `… | https://calm-river-1234.trycloudflare.com |` → that URL; with two URLs → the last; with none → `null`; ignores `https://api.trycloudflare.com/` (the provisioning endpoint).
  - `webhookUrl('https://a.trycloudflare.com', 'orders/create')` → `'https://a.trycloudflare.com/webhook/shopify/orders-create'`.
  - `planSubscriptions`: (a) empty existing → create one; (b) existing with the same topic+url → keep, nothing created; (c) existing for the topic with an old trycloudflare url → delete it + create; (d) two existing for the topic (one current, one old tunnel) → keep current, delete old; (e) existing for the topic with a non-tunnel url (`https://example.com/hook`) → untouched (neither keep nor delete) and still create ours; (f) existing old-tunnel subscription for a topic **not** desired → deleted (stop-time cleanup when `desired = []`).
  - `redact('token shpat_abc and abc', ['shpat_abc', ''])` → `'token [redacted] and abc'`.
  - `modeWarning('live','live')` → `null`; `('live','mock')` → contains `restart n8n`; `('mock','live')` → contains `mock senders`; `(undefined, undefined)` → treats both as `mock` → `null`.

- [ ] **Step 2: Run** `node --test tests/shopify-live/live-lib.test.js`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** the functions above. `findTunnelUrl` regex: `/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/g`, take the last match.

- [ ] **Step 4: Run** the same command. Expected: all pass.

- [ ] **Step 5:** Leave changes unstaged.

---

### Task 3: Shopify Admin client (`scripts/lib/shopify-admin.js`)

**Files:**
- Create: `scripts/lib/shopify-admin.js`
- Test: `tests/shopify-live/admin.test.js`

**Interfaces:**
- Consumes: `redact` from Task 2.
- Produces: `createAdmin({ shopDomain, clientId, clientSecret, apiVersion, fetchImpl = fetch }) -> { getToken(): Promise<string>, listSubscriptions(gqlTopics: string[]): Promise<{id, topic, url}[]>, createSubscription(gqlTopic, url): Promise<string /*id*/>, deleteSubscription(id): Promise<void> }`, and constant `API_VERSION` (current stable, e.g. `'2026-10'`: confirm via Context7 `/websites/shopify_dev_api_admin`).

- [ ] **Step 1: Look up** the pinned version's Admin GraphQL field names with Context7 (`webhookSubscriptions` query, `webhookSubscriptionCreate`, `webhookSubscriptionDelete`, and whether the callback is `uri` or `endpoint { … on WebhookHttpEndpoint { callbackUrl } }` in that version). Use what the docs say; note the doc URL in a comment.

- [ ] **Step 2: Write the failing tests** with a fake `fetchImpl` that records calls and returns canned responses:
  - `getToken` POSTs to `https://{shop}/admin/oauth/access_token` with form body `grant_type=client_credentials&client_id=…&client_secret=…`; returns `access_token`; a second call within the expiry uses the cache (one fetch call).
  - `getToken` with a 401 response rejects with a message containing the shop domain and `401` and **not** containing the client secret or client id.
  - `listSubscriptions(['ORDERS_CREATE'])` POSTs to `https://{shop}/admin/api/{API_VERSION}/graphql.json` with header `X-Shopify-Access-Token`, and maps the nodes to `{id, topic, url}`.
  - `createSubscription` returns the new id; a response with `userErrors: [{message:'Address is invalid'}]` rejects with `Address is invalid`.
  - GraphQL top-level `errors` → rejects; the thrown message is passed through `redact` (the access token never appears).
  - `shopDomain` not matching `/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/` → `createAdmin` throws `SHOPIFY_STORE_DOMAIN must look like name.myshopify.com` (prevents sending the secret to another host).

- [ ] **Step 3: Run** `node --test tests/shopify-live/admin.test.js`. Expected: FAIL.

- [ ] **Step 4: Implement.** Token cached until 60 s before `expires_in`; every fetch has `AbortSignal.timeout(15000)`; on 429 wait for `Retry-After` (max 2 retries).

- [ ] **Step 5: Run** the tests. Expected: all pass.

- [ ] **Step 6:** Leave changes unstaged.

---

### Task 4: CLI `scripts/shopify-demo.js`

**Files:**
- Create: `scripts/shopify-demo.js`
- Modify: `tests/shopify-live/live-lib.test.js` (add `waitForTunnelUrl` tests), `scripts/lib/shopify-live.js` (add `waitForTunnelUrl`)

**Interfaces:**
- Consumes: Task 2 helpers, Task 3 `createAdmin`, `tests/lib/env.js` (`readEnv`, `secret`).
- Produces (in `shopify-live.js`): `waitForTunnelUrl(readLog: () => Promise<string>, { timeoutMs = 45000, intervalMs = 1000, sleep }) -> Promise<string>`, rejects with `Tunnel URL did not appear within 45 s` on timeout.
- CLI: `node scripts/shopify-demo.js start [--topics orders/create,…] | stop | status`. Env from `.env`: `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, `APP_MODE`.

- [ ] **Step 1: Write failing tests for `waitForTunnelUrl`:** URL present on the third read → resolves it after 3 reads; never present with `timeoutMs: 50, intervalMs: 10` and a fake `sleep` → rejects with `/did not appear within/`.

- [ ] **Step 2: Run** `node --test tests/shopify-live/live-lib.test.js`. Expected: the new tests fail.

- [ ] **Step 3: Implement `waitForTunnelUrl`**, then run. Expected: pass.

- [ ] **Step 4: Implement the CLI** (`execFileSync('docker', [...])` with `cwd: ROOT`, as `tests/lib/db.js` does):
  - **start:**
    1. Read env, then the container mode (`docker compose exec -T n8n printenv APP_MODE`, or `'not running'`), and print `modeWarning`.
    2. `up -d webhook-gate cloudflared` under the `tunnel` profile.
    3. `waitForTunnelUrl` over `logs cloudflared`.
    4. `getToken`, then `listSubscriptions(all three gql topics)`, `planSubscriptions(existing, desired)`, apply the deletes, then the creates.
    5. Self-check through the tunnel with `fetch`: `GET <tunnel>/` → expect 404 with header `x-gate: denied`; unsigned `POST <tunnel>/webhook/shopify/orders-create` → expect 401.
    6. Print the URL, the topics, and kept/created/deleted counts.

    On any failure after the containers start: print the redacted error, run the stop routine, exit 1.
  - **stop:** token, `planSubscriptions(existing, [])`, delete; then `stop cloudflared webhook-gate`. Works even when the tunnel is already down.
  - **status:** mode (`.env` + container), whether the containers are running, the current tunnel URL, our subscriptions (topic → url).
  - Never print env values. Every error goes through `redact(msg, [clientId, clientSecret, token])`.

- [ ] **Step 5: Dry check without Shopify:** with the user's approval, run `node scripts/shopify-demo.js status` before the `.env` values exist. Expected: a clear `SHOPIFY_STORE_DOMAIN is not set in .env`, exit 1, nothing started.

- [ ] **Step 6:** Leave changes unstaged.

---

### Task 5: Mock senders refuse in live mode

**Files:**
- Modify: `tests/lib/http.js` (`postShopify`), `tests/send_webhook.py`
- Test: `tests/lib/lib.test.js`

**Interfaces:**
- Produces: `assertMockMode(env = readEnv()) -> void` in `tests/lib/env.js`; throws `APP_MODE is live: mock senders are off so fake data is never saved as real. Set APP_MODE=mock first.` when `(process.env.APP_MODE || env.APP_MODE) === 'live'`.

- [ ] **Step 1: Failing tests:** `assertMockMode({APP_MODE:'live'})` throws the message; `{APP_MODE:'mock'}` and `{}` do not.
- [ ] **Step 2: Run** `node --test tests/lib/lib.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** it, and call it first in `postShopify`. In `send_webhook.py`, the same check after reading env: `sys.exit(<same message>)`.
- [ ] **Step 4: Run** the full unit command from README plus `tests/shopify-live/*.test.js`. Expected: all pass (previous count 587 + the new tests).
- [ ] **Step 5:** Leave changes unstaged.

---

### Task 6: Docs and setup guide

**Files:**
- Create: `docs/shopify-live-setup.md`
- Modify: `.env.example`, `docs/architecture.md` ("Mock and live mode" section + the diagram), `docs/setup-guide.md`, `README.md` (unit command glob, a "Live Shopify demo" section, folder table: `infra/`)

- [ ] **Step 1: `.env.example`:** add `SHOPIFY_STORE_DOMAIN=your-dev-store.myshopify.com`, `SHOPIFY_CLIENT_ID=`, `SHOPIFY_CLIENT_SECRET=`, each with a one-line comment. Note that in live mode `SHOPIFY_WEBHOOK_SECRET` must be the app's client secret.
- [ ] **Step 2: `docs/shopify-live-setup.md`** for the user, as numbered steps:
  1. Partner account and dev store.
  2. Dev Dashboard app: Settings → Apps → Develop apps → Build apps in Dev Dashboard → Create app.
  3. Version: default app URL `https://shopify.dev/apps/default-app-home`, webhooks API version = the script's `API_VERSION`, scopes `read_orders`. Release.
  4. Select a distribution method.
  5. Access requests → Protected customer data → Customer data + fields **Name** and **Email** → Data protection details → Save.
  6. Install the app on the dev store (reinstall after changing the scopes).
  7. Copy the client ID and client secret into `.env`, and set `SHOPIFY_WEBHOOK_SECRET` to the same secret.
  8. Enable the test payment gateway, or use a draft order marked as paid.
  9. Use a customer email address you own.

  Then a demo runbook: approve the restart → `APP_MODE=live` → `start` → place order → check → `stop` → `APP_MODE=mock`. Add a troubleshooting table: 401 from the Guard (wrong secret), missing email (protected data), tunnel URL timeout, subscription `Address is invalid`.
- [ ] **Step 3:** Run the doc links/commands check by eye against Tasks 1–5 names; leave unstaged.

---

### Task 7: Go live with Module 1 (needs the user)

- [ ] **Step 1:** The user completes `docs/shopify-live-setup.md` steps 1–9. Claude doesn't read `.env`; `status` confirms the values are present.
- [ ] **Step 2: Ask the user, then** set `APP_MODE=live` (the user edits `.env`) and recreate n8n only: `docker compose up -d n8n`. Verify health is `healthy` and `docker compose exec -T n8n printenv APP_MODE` → `live`.
- [ ] **Step 3: Ask the user, then** `node scripts/shopify-demo.js start`. Expected output: tunnel URL, `orders/create: created 1`, self-check `GET / → 404 (gate)`, `unsigned POST → 401`.
- [ ] **Step 4:** The user places a test order. Claude verifies with real output only:
  - n8n execution of Module 1 ends `processed` (n8n MCP `search_workflow_executions` / `get_workflow_execution`).
  - DB: the new `orders` row has `is_simulated = false` and a `processed_events` row is completed.
  - `automation_logs` shows `success`.
  - Mailpit has the confirmation email (Playwright).
  - Slack has the post.
  - Langfuse has the trace (MCP).
- [ ] **Step 5: Duplicate check:** in the Dev Dashboard, open the app's webhook delivery log and confirm the delivery got 200 (and, if Shopify retried it, that the copy got 200 `duplicate` and no second order row exists).
- [ ] **Step 6: Screenshots** (Playwright: the Mailpit email, the n8n execution, the DBeaver-equivalent SQL result) → `docs/screenshots/`, plus a README gallery entry marked "real Shopify dev store".
- [ ] **Step 7: Ask, then** `stop`; the user sets `APP_MODE=mock`; ask, then `docker compose up -d n8n`; confirm `printenv APP_MODE` → `mock`, and a mock sender works again.
- [ ] **Step 8:** `differential-review` of all Phase A changes. Completion report with a Security Review section and a Browser Testing Report.
- [ ] **Step 9:** Teaching workflow (see Global Constraints), including `manual test cases/MODULE-LIVE-EDITOR-TESTS.md`, generated by script, with the JSON blocks checked.

---

## Phase B (outline, planned in detail after Phase A): Module 6a live

- Add scopes `read_products`, `write_products`, `read_inventory`; reinstall the app.
- `scripts/shopify-seed-products.js`: creates the mock products in the dev store (Admin GraphQL `productSet`, tracked inventory), then inserts **new** `products` rows with `is_simulated = false` and the real product / variant / inventory-item IDs. Mock rows are untouched. It shows the SQL and asks before writing.
- `start --topics orders/create,inventory_levels/update`. Change stock in the admin → 6a runs → `inventory_logs` + low-stock Slack alert.

## Phase C (optional, decide after B): Module 4a live

- `checkouts/create` topic. An abandoned checkout in the dev store → 4a. Check `accepts_marketing` handling with real data.
