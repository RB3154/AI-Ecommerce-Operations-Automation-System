# Sample payloads

Webhook bodies shaped like real Shopify webhooks (only the fields this project uses). They are sent to the n8n webhook endpoints in later phases to simulate Shopify events.

| File | Shopify topic | Scenario |
|---|---|---|
| `shopify-orders-create.json` | `orders/create` | New order #1011 from a **new** customer (Meera Nair): Stride Lite shoes + socks = ₹2,948 |
| `shopify-orders-create.invalid.json` | `orders/create` | Invalid: no order `id`, empty email, negative total, no line items. Must be rejected and logged |
| `shopify-inventory-levels-update.json` | `inventory_levels/update` | Bluetooth Earbuds Pro stock drops 40 → 7 (below threshold 10, so a low-stock alert) |
| `shopify-checkouts-create.json` | `checkouts/create` | New abandoned checkout: Neha leaves a ₹7,499 smartwatch in her cart |

## Headers Shopify sends (the simulator will send them too)

| Header | Purpose |
|---|---|
| `X-Shopify-Topic` | Event type, e.g. `orders/create` |
| `X-Shopify-Webhook-Id` | Unique per delivery attempt group. **Used for duplicate detection** |
| `X-Shopify-Hmac-Sha256` | Base64 HMAC-SHA256 of the raw body, keyed with the webhook secret. **Used to verify authenticity** |
| `X-Shopify-Shop-Domain` | Which store sent it |

## Duplicate test
Send the same file twice with the **same** `X-Shopify-Webhook-Id`. Expected result: the second delivery is detected, nothing is processed again, and an `automation_logs` row with status `skipped_duplicate` is written.

All IDs are fictional and all emails use the reserved `example.com` domain.
