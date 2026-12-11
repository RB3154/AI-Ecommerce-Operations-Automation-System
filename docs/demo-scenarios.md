# Demo scenarios

A script for showing the system: one headline demo that crosses five workflows, then one short scenario per module.
Every command here was run during the project; the recorded results are in
[`tests/test-results.md`](../tests/test-results.md). Everything is mock data: emails land in Mailpit, refunds are
`simulated`.

**Before you start:** `docker compose up -d`, all workflows published in n8n, and four windows open: n8n
**Executions** (http://localhost:5679), **Mailpit** (http://localhost:8025), the **Slack** channel, and **DBeaver**
(`localhost:5433`, database `ecommerce`). Run commands from the project root. Each scenario sends real Mailpit emails
and/or Slack messages.

**Tidy-up after a demo** (puts the business data back to the mock seed; n8n workflows are kept):
`docker compose exec postgres bash /database/load-ecommerce.sh` (Git Bash: put `MSYS_NO_PATHCONV=1 ` in front).

---

## Headline: one customer, five workflows (about 3 minutes)

**Say:** "A customer orders running shoes, asks where they are, returns them, and the owner approves the refund.
Watch every system react, and a person stay in charge of the money."

```bash
node tests/journey/run-journey.js
```

**Show, step by step as the script prints PASS lines:**

1. **Order** (Module 1): n8n execution; Mailpit "order confirmation"; Slack "new order"; DBeaver → `orders` (one row,
   `is_simulated = true`). The script sends the same delivery again and gets `duplicate`.
2. **"Where is my order?"** (Module 2b): the printed reply names the order and its real status and total.
3. **Return** (Module 3a): Mailpit "we received your return request"; Slack message with ✅ Approve / ❌ Reject.
4. **You click ✅ Approve in Slack**, type your name, confirm (Module 3b): the page shows "Simulated"; Mailpit gets
   the refund email; DBeaver → `return_requests`: `approved`, `simulated`, `SIM-…`, ₹2,499.
5. **Report numbers** (Module 7): the script checks today's orders went up by 1 and refunds by ₹2,499.

**Expected:** `Journey …: all 6 steps passed.` (Phase 6 run: order #97338484, refund `SIM-598-e6b71cc0`.)
**Tidy-up:** not needed; each run uses new ids. The order and refund appear in the next daily report as mock data.

---

## Module 1 · A new order

**Say:** "Shopify tells us about a new order; we check it really came from Shopify, save it once, and email the
customer."

```bash
python tests/send_webhook.py orders/create tests/sample-payloads/shopify-orders-create.json
```

**Show:** HTTP 200 `accepted`; Mailpit confirmation for #1011; Slack new-order summary; DBeaver → `orders`,
`automation_logs`. **Then run the same command again:** a new delivery of the same order → `duplicate_order`, no
second email. **Tidy-up:** the reset command, so #1011 is new again.

## Module 2 · Customer support

**Say:** "A customer asks about their order; the assistant looks it up and answers with real data. Anything it can't
answer safely goes to a person."

```bash
python tests/module-2/send_support.py "Where is my order #1005?"
python tests/module-2/send_support.py "I want to talk to a real person please."
```

**Show:** the first reply gives #1005's real status and total; the second is a holding reply plus a Slack alert
"needs a person" (`human_requested`); DBeaver → `support_conversations` (`answered`, `escalated`). The full AI
question set: `node tests/ai-quality/run-ai-quality.js` (about 10 minutes).

## Module 3 · Return and refund approval

**Say:** "Code checks the rules and works out the amount; a person approves. The AI never moves money."

```bash
# once, for test orders #T3001–#T3004 (PowerShell: see docs/setup-guide.md)
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 < tests/module-3/e2e-orders.sql
python tests/module-3/send_return.py send --order T3001 --sku FTW-RS-005 --reason "The sole arrived torn"
```

**Show:** reply `eligible_for_review` with the amount; Mailpit email; Slack Approve / Reject; click **Approve** (or
**Reject** with a reason); the decision page; Mailpit decision email. **Then click the same link again:** "This link
is no longer valid." **Tidy-up:** the reset command.

## Module 4 · Abandoned cart recovery

**Say:** "A cart left at checkout is remembered; reminders go out later, at most two, only with consent."

```bash
python tests/send_webhook.py checkouts/create tests/module-4/payloads/e2e-cart.json
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 < tests/module-4/e2e-carts.sql
```

Then in n8n open **Module 4b · Recovery check** and click **Execute workflow** on **Run now**.

**Show:** the webhook reply `saved` (no email yet); after Run now, Mailpit "You left something in your cart" emails
with items and ₹ prices from the cart; DBeaver → `abandoned_carts` (`contacted`, `recovered`, `exhausted`) and
`abandoned_cart_messages`. **Run now again:** nothing is sent twice. **Tidy-up:** the reset command.

## Module 5 · Product recommendations

**Say:** "The AI understands what the customer wants, but only picks from products the database says are in stock and
within budget."

```bash
python tests/module-5/send_recommend.py "Road running shoes under 3000"
```

**Show:** up to 3 products with prices and stock from the database; DBeaver → `recommendation_requests`. No email or
Slack. **Tidy-up:** none needed.

## Module 6 · Inventory alerts and the daily stock report

**Say:** "Stock changes arrive from Shopify; the team hears about it only when a product's status changes."

```bash
python tests/send_webhook.py inventory_levels/update tests/sample-payloads/shopify-inventory-levels-update.json
python tests/send_webhook.py inventory_levels/update tests/sample-payloads/shopify-inventory-levels-update.out-of-stock.json
```

Then in n8n open **Module 6b · Daily Inventory Report** and click **Execute workflow** on **Run now (manual test)**.

**Show:** Slack "Low stock", then "Out of stock" for Bluetooth Earbuds Pro; DBeaver → `inventory_logs`; the daily
report in Slack with every number from SQL. **Tidy-up:** the reset command.

## Module 7 · Business report

**Say:** "Every morning the owner gets yesterday's numbers, straight from the database, with a short summary the AI
wrote and code checked."

```bash
docker compose exec -T -e N8N_RUNNERS_BROKER_PORT=5699 -e REPORT_DATE=2026-12-10 n8n n8n execute --id=m7BizReportFlow1
```

**Show:** Mailpit report email (sales, orders, returns, refunds, carts, support, stock, each with up / down / same);
Slack ping; DBeaver → `reports`. **Run it again:** "already sent" (one report per day). Pick a `REPORT_DATE` not yet
reported to see a fresh one. **Tidy-up:** none needed.

## Phase 5 · A crash is caught

**Say:** "If a workflow crashes mid-run, the safety net records it, frees the stuck Shopify delivery so Shopify's
retry is processed, and alerts the team."

Use the setup of editor test **T1** in `manual test cases/PHASE-5-ERROR-HANDLER-EDITOR-TESTS.md` (local only).

**Show:** Slack crash alert naming the module and the failed node; DBeaver → `automation_logs` (`workflow/crashed`,
`failed`) and `processed_events` (the ticket now `failed`, so a retry is let through). Also:
`node tests/e2e/busy-check.js` shows a copy of a delivery that is still processing getting **503 busy**.
