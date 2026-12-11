# Shopify live store (APP_MODE=live): design

Date: 2026-12-11 · Status: draft for approval

## 1. Intent and why

The project is finished in mock mode: test scripts send Shopify-shaped, correctly signed webhooks to n8n.
The user wants **portfolio proof that the same workflows work with real Shopify**: a real order placed in a
Shopify development store goes through the real webhook path (signature check, duplicate guard, save, email,
Slack) without code written just for the demo. It is not for running a real shop.

**Success looks like:** the user places an order in the dev store, and within seconds there is a new
`orders` row with `is_simulated = false`, an `automation_logs` success row, an email in Mailpit and a Slack
post, plus README screenshots that show it. Then the same for an inventory change (6a).

## 2. Goals, non-goals, anti-goals

Goals
1. A Shopify **Dev Dashboard** custom app on a development store that sends `orders/create` (then
   `inventory_levels/update`, optionally `checkouts/create`) webhooks to n8n.
2. A **free Cloudflare quick tunnel** (no account) that runs only during a demo.
3. Only the **three Shopify webhook paths** reachable from the internet; everything else returns 404.
4. One command to start a demo and one to stop it, including re-registering the changing tunnel URL with Shopify.
5. Module 1 live first (end to end, verified), then 6a, then (optional) 4a. One module at a time.

Non-goals
- Real refunds (3b keeps its "live refunds are not built yet" ending).
- Pulling data from Shopify on a schedule, or syncing the whole catalogue continuously.
- A named tunnel, custom domain or always-on public endpoint.
- Changing how the AI, Langfuse or Qdrant parts work.

Anti-goals (failure even if it "works")
- The n8n editor, REST API or any non-Shopify webhook (2b, 3a, 3b, 5) reachable through the tunnel.
- Shopify secrets in workflow JSON, git, logs or chat.
- Mock test data being saved as `is_simulated = false`, or real orders saved as simulated.
- A real customer receiving email: confirmation emails keep going to Mailpit.

## 3. Constraints (checked in current docs, 2026-12-11)

- **Custom apps:** since 1 Jan 2026 new custom apps are created in the **Dev Dashboard**
  (Store admin → Settings → Apps → Develop apps → Build apps in Dev Dashboard). Legacy admin-created apps
  can no longer be made. (help.shopify.com/en/manual/apps/install-setup-apps)
- **Access token:** client credentials grant: `POST https://{shop}.myshopify.com/admin/oauth/access_token`
  with `client_id`, `client_secret`, `grant_type=client_credentials`; token valid 24 h, no refresh token,
  re-request when needed. (shopify.dev/docs/apps/build/authentication-authorization/access-tokens)
- **Webhook signature:** for a Dev Dashboard app, webhooks are signed with the app's **client secret**, so
  `SHOPIFY_WEBHOOK_SECRET` = client secret. *(To confirm on the first real delivery: if the Guard returns 401,
  check this first.)*
- **Protected customer data:** `read_orders` order webhooks need Dev Dashboard → app → Settings → Access
  requests → Protected customer data → Customer data **plus the Name and Email fields** (Level 2). On a dev
  store no review is needed (after "Save"); the app must be reinstalled to pick up the grant. A distribution
  method must be selected first. Without the Email field the payload has no email and Module 1 rejects it.
  (shopify.dev/docs/apps/launch/protected-customer-data)
- **Quick tunnel:** `cloudflared tunnel --url <origin>` gets a random `*.trycloudflare.com` HTTPS URL, no
  account, no uptime guarantee, "not for production". With `--url` the config-file ingress rules are ignored,
  so path filtering must happen in front of n8n, not in cloudflared.
- **Project rules:** n8n is bound to 127.0.0.1:5679; never restart services, install anything or run workflows
  without approval; secrets only in `.env` (never opened by Claude) or n8n credentials.

## 4. Approaches considered

| # | Approach | Trade-off | Decision |
|---|---|---|---|
| 1 | **Quick tunnel during demos** → filter proxy → n8n | Real end-to-end proof through the Guard; URL changes each start, so a script re-registers webhooks | **Chosen by the user** |
| 2 | Shopify CLI `webhook trigger` to localhost | No tunnel, but Shopify's canned sample payloads, not the store's orders: weak proof | Rejected |
| 3 | n8n polls the Admin API for new orders | No tunnel, real data, but skips the webhook path and the Guard (the part worth showing) | Rejected |

Tunnel kind: **free quick tunnel, no account** (user's choice) over a named tunnel (fixed URL but needs a
Cloudflare account and a paid domain).

## 5. Design

### 5.1 Picture

```
Shopify dev store ──HTTPS──▶ *.trycloudflare.com ──▶ cloudflared (container)
                                                        │ http://webhook-gate:8080
                                                        ▼
                                             webhook-gate (nginx container)
                                  allow: POST /webhook/shopify/orders-create
                                         POST /webhook/shopify/inventory-levels-update
                                         POST /webhook/shopify/checkouts-create
                                  everything else → 404
                                                        │ http://n8n:5678
                                                        ▼
                                  n8n (unchanged) → SUB · Shopify Webhook Guard → Module 1 / 6a / 4a
```

### 5.2 New Docker services (Compose profile `tunnel`)

Both live in `docker-compose.yml` under `profiles: ["tunnel"]`, so `docker compose up` keeps starting only
the existing services; they start only with `--profile tunnel`. Starting them does **not** restart n8n.

- **`webhook-gate`**: official `nginx` alpine image, pinned version. Config file
  `infra/webhook-gate/nginx.conf` (read-only mount). Exact-match `location =` blocks for the three paths,
  `POST` only, body limit (e.g. 1 MB), proxies to `http://n8n:5678` with the original body and headers
  untouched (the HMAC is computed over the raw body). Every other path and method → 404. No published port
  (only reachable inside the Docker network). Access log without query strings or bodies.
- **`cloudflared`**: official `cloudflare/cloudflared` image, pinned version.
  Command: `tunnel --no-autoupdate --url http://webhook-gate:8080`. No published port, no volumes, no token.
  The public URL is read from its log.

Supply-chain check (Trail of Bits `supply-chain-risk-auditor`) on both images before first use, and an
`insecure-defaults` check on the new Compose and nginx config.

### 5.3 Scripts (Node, no new npm dependencies; built-in `fetch` and `crypto`)

- `scripts/shopify-demo.js start`
  1. `docker compose --profile tunnel up -d webhook-gate cloudflared`.
  2. Wait for the `https://….trycloudflare.com` URL in the cloudflared log (timeout ~30 s).
  3. Get an access token (client credentials grant; values loaded from `.env` at runtime, never printed).
  4. For each enabled topic: list existing webhook subscriptions (Admin GraphQL), delete ours whose URL is an
     old trycloudflare address, create one for `<tunnel>/webhook/shopify/<path>`. Idempotent: running it
     twice leaves one subscription per topic.
  5. Self-check: `GET <tunnel>/` must return 404 (editor not exposed) and an unsigned `POST` to the orders
     path must return 401 from the Guard.
  6. Print the URL and the topics registered. Remind that `APP_MODE` must be `live`.
- `scripts/shopify-demo.js stop`: delete our subscriptions, then `docker compose --profile tunnel stop
  cloudflared webhook-gate` (stop, not remove; nothing persistent to lose).
- `scripts/shopify-demo.js status`: tunnel URL, registered subscriptions, `APP_MODE`.
- Admin API version pinned in one constant (current stable at build time, checked in the docs).
- Topics enabled by a flag, so phase A registers only `orders/create`.

### 5.4 Configuration (`.env` / `.env.example`)

New variables (documented in `.env.example`, values filled by the user, never read by Claude):
`SHOPIFY_STORE_DOMAIN` (e.g. `my-dev-store.myshopify.com`), `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`.
`SHOPIFY_WEBHOOK_SECRET` is set to the same value as the client secret.

These are used only by the host script; n8n keeps receiving just `APP_MODE` and `SHOPIFY_WEBHOOK_SECRET`.
Changing them in n8n's environment needs **one n8n restart** (asked for first). The existing mock test
scripts sign with `SHOPIFY_WEBHOOK_SECRET` from `.env`, so they keep working after the change.

### 5.5 Mode switching rule

`APP_MODE` stays the single switch and the workflows stay unchanged.
- **live**: during demos. The mock sender scripts (`tests/send_webhook.py`, journey/e2e senders) refuse to run
  when `APP_MODE=live`, so they cannot save fake data as real. (Small guard added to those scripts.)
- **mock**: the default, back after the demo (another n8n restart, asked for first).

### 5.6 Phases (one at a time, each verified before the next)

- **A. Module 1 (orders)**: user creates the Partner account, dev store and Dev Dashboard app (scopes
  `read_orders`; protected customer data with Name + Email; distribution selected; installed on the store),
  fills `.env`. Claude builds the gate, tunnel profile and script, runs the security checks, and after
  approval restarts n8n in live mode. The user places a test order with a Mailpit-safe address; Claude checks
  the execution, DB rows, Mailpit, Slack and the Langfuse trace, then takes screenshots.
- **B. Module 6a (inventory)**: add `read_inventory`, `read_products`, `write_products` scopes.
  `scripts/shopify-seed-products.js` creates our mock products in the dev store (Admin GraphQL) and stores
  their real product / variant / inventory-item IDs in the `products` table as **new rows with
  `is_simulated = false`** (mock rows untouched). Then a stock change in the Shopify admin triggers 6a.
  This needs a DB write, so it is shown and approved first.
- **C. Module 4a (checkouts, optional)**: an abandoned checkout in the dev store. Decide after B.

### 5.7 Testing and evidence

- Unit tests for the script's pure parts (URL parsing from the log, subscription diff), with the existing
  test runner.
- An nginx gate test against the running container: allowed paths reach n8n, editor, `/rest/…`, other
  webhooks and `GET` return 404.
- Live checks reported with real output only (execution id, rows, email, Slack). Simulated vs real stays
  clearly marked.
- Teaching steps (story, tech explanation, flowchart artifact, explain-back, quiz) after each phase, and a
  `manual test cases/MODULE-LIVE-EDITOR-TESTS.md` as usual.

### 5.8 Security notes

- Exposure is three POST paths, only while the demo runs; each is protected by the HMAC Guard (fail closed),
  duplicate claim and body validation.
- The quick-tunnel URL is random but should be treated as public.
- Shopify client secret = webhook secret; a leak would let someone forge webhooks and get an Admin API token,
  so it lives only in `.env`.
- Test orders use synthetic customer names and Mailpit-delivered addresses; no real customer data.

## 6. What the user does (Claude cannot)

1. Create a Shopify Partner account and a development store.
2. Create the Dev Dashboard app, set scopes, protected customer data (Name, Email), distribution, install it.
3. Put the store domain, client ID and client secret into `.env`.
4. Place test orders (and later stock changes) in the dev store.

## 7. Calls made during the builder check (Claude's, open to correction)

- **Test orders:** placed either through the storefront with Shopify's test payment gateway or as a draft
  order in the admin marked as paid; both fire `orders/create`. The order must have a customer with an email.
- **Shopify's own emails:** Shopify itself may email the customer on a dev-store order, outside our Mailpit.
  So test customers use an address the user owns (e.g. a `+shopifytest` alias), never someone else's.
- **Side effects while live:** 3b's "Approve" ends at "live refunds are not built yet" (no refund), and all
  three Shopify modules mark new rows as real. That is expected and is why live mode is demo-only.
- **Subscriptions via the Admin API** (not the app's TOML config), because the URL changes every demo.

## 8. Left to the builder

- Exact nginx and cloudflared image tags (current stable, pinned).
- Admin API version constant (current stable at build time).
- Script output wording; how long to wait for the tunnel URL.
- Whether the "refuse in live mode" guard lives in a shared helper in `tests/lib`.
