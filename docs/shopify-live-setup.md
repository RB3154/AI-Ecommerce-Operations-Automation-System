# Live Shopify demo: setup and runbook

A real order from a Shopify **development store** runs through the same Module 1 workflow as the mock tests. During a demo a
free Cloudflare quick tunnel gives n8n a public HTTPS address, and a small gate (nginx) in front of n8n lets through only the
three Shopify webhook paths. Everything else (the editor, the REST API, the other webhooks) answers 404.
Design: [superpowers/specs/2026-12-11-shopify-live-store-design.md](superpowers/specs/2026-12-11-shopify-live-store-design.md).

```
Shopify ──HTTPS──▶ *.trycloudflare.com ──▶ cloudflared ──▶ webhook-gate (3 POST paths only) ──▶ n8n ──▶ Guard ──▶ Module 1
```

## Part 1: one-time Shopify setup (about 20 minutes)

1. **Partner account and development store.** Sign up at partners.shopify.com, then Stores → Add store → **Development store**.
   Add one or two products.
2. **Create the app.** In the store admin: Settings → Apps → **Develop apps** → **Build apps in Dev Dashboard** → **Create app**,
   name it (for example `n8n ops demo`), then **Create**.
3. **First version of the app** (in the Dev Dashboard):
   - App URL: keep the default `https://shopify.dev/apps/default-app-home` (the app has no pages).
   - Webhooks API version: **2026-10** (the same as `API_VERSION` in `scripts/lib/shopify-admin.js`).
   - Access scopes: `read_orders`.
   - **Release.**
4. **Distribution:** choose a distribution method for the app (custom distribution to your development store). Shopify requires
   this before you can request customer data.
5. **Customer data:** app → Settings → **Access requests** → Protected customer data → **Manage** → tick **Customer data**,
   then the fields **Name** and **Email**, and give a reason ("order confirmation emails in a portfolio demo"). Fill in the data
   protection details and **Save**. On a development store no review is needed.
   Without the Email field, Shopify blanks the customer's email and Module 1 rejects the order.
6. **Install** the app on your development store. After changing scopes or customer-data access, reinstall it.
7. **Credentials into `.env`** (never into a workflow or chat): from app → Settings, copy the **Client ID** and **Client secret**.

   ```
   SHOPIFY_STORE_DOMAIN=your-dev-store.myshopify.com
   SHOPIFY_CLIENT_ID=<client id>
   SHOPIFY_CLIENT_SECRET=<client secret>
   SHOPIFY_WEBHOOK_SECRET=<the same client secret>
   ```

   Shopify signs every webhook with the client secret, so the Guard needs the same value. The demo script refuses to open the
   tunnel if `SHOPIFY_WEBHOOK_SECRET` is missing, still `change-me`, or different from the client secret.
   The mock test scripts sign with `SHOPIFY_WEBHOOK_SECRET` too, so they keep working after the change.
8. **Test payments:** Settings → Payments → enable the test gateway ("Bogus Gateway") for a storefront checkout, **or** create a
   **draft order** in the admin and mark it as paid. Both send the same `orders/create` webhook.
9. **Test customer email:** use an address you own (for example `you+shopifytest@gmail.com`). Shopify itself may email that
   customer; our confirmation email still goes to Mailpit.

## Part 2: running a demo

| Step | Command / action | Notes |
|---|---|---|
| 1 | Set `APP_MODE=live` in `.env`, then `docker compose up -d n8n` | Recreates n8n only. Mock senders now refuse to run. |
| 2 | `node scripts/shopify-demo.js start` | Starts the gate + tunnel, registers the webhook, self-check: editor 404 (gate), unsigned order 401 (Guard) |
| 3 | Place a test order in the dev store | Check n8n Executions, DBeaver `orders` (`is_simulated = false`), Mailpit, Slack |
| 4 | `node scripts/shopify-demo.js stop` | Deletes the webhook subscription in Shopify, stops the tunnel and gate |
| 5 | Set `APP_MODE=mock` in `.env`, then `docker compose up -d n8n` | Back to normal |

`node scripts/shopify-demo.js status` shows both modes (`.env` and the running n8n), the tunnel URL and the registered webhooks.
Later phases add topics: `start --topics orders/create,inventory_levels/update`.

Rules while live:
- The tunnel URL is random but public: stop the tunnel when the demo is over.
- In live mode, an approved refund in Module 3b ends at "live refunds are not built yet": no refund is made.
- Never run `docker compose --profile tunnel up -d` without naming the two services: the script uses
  `up -d --no-deps webhook-gate cloudflared` so n8n is never recreated by the tunnel.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Order runs end `rejected`, Shopify shows 401 | n8n still has the old `SHOPIFY_WEBHOOK_SECRET` | Set it to the client secret, `docker compose up -d n8n` |
| Order runs end `invalid payload: Missing or invalid customer email` | Customer data / Email field not granted, or the order has no customer | Part 1 step 5, reinstall the app; give the order a customer |
| `Tunnel URL did not appear within 45 s` | No network, or Cloudflare rate-limited quick tunnels | Wait a minute, run `start` again |
| `Shopify token request ... failed with HTTP 400/401` | Wrong client ID/secret, or the app is not installed | Part 1 steps 6–7 |
| `Address is invalid` when registering | The tunnel URL was not reachable yet | Run `start` again |
| `.env says APP_MODE=live but n8n is running with "mock"` | n8n not recreated after editing `.env` | `docker compose up -d n8n` |
| `Not starting the tunnel: the running n8n uses a different SHOPIFY_WEBHOOK_SECRET than .env` | `.env` was edited but n8n wasn't recreated, so the Guard would still check with the old (maybe public) secret | `docker compose up -d n8n`, then `start` again |
| Shopify shows some deliveries answered 429 | More than ~10 requests a second hit the gate (rate limit) | Nothing: Shopify retries; real demos never get near it |
