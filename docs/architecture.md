# Architecture

How the system fits together: what starts each workflow, which services it uses, where the trust boundaries are,
and what the AI is (and is not) allowed to do. Per-workflow detail is in
[workflow-documentation.md](workflow-documentation.md); setup is in [setup-guide.md](setup-guide.md).

## The big picture

```mermaid
flowchart LR
  subgraph Triggers
    SH[Shopify webhooks<br/>orders, checkouts, inventory]
    WEB[Website forms<br/>support, returns, recommendations]
    SL[Slack Approve / Reject link]
    SC[Schedules<br/>6-hourly, daily, weekly]
  end

  subgraph Modules["n8n modules (11)"]
    M1[1 Order Management]
    M2a[2a Build Knowledge Base]
    M2b[2b AI Customer Support]
    M3a[3a Return Requests]
    M3b[3b Refund Decision]
    M4a[4a Cart Received]
    M4b[4b Recovery Check]
    M5[5 Product Recommendations]
    M6a[6a Inventory Update]
    M6b[6b Daily Inventory Report]
    M7[7 Business Report]
  end

  subgraph Subs["Shared sub-workflows (5)"]
    G[Shopify Webhook Guard]
    FR[Finish run]
    NS[Notify Slack]
    LG[Log Automation Event]
    EH[Error Handler]
  end

  subgraph Services
    PG[(Postgres<br/>ecommerce)]
    QD[(Qdrant<br/>support_kb)]
    OL[Ollama bge-m3]
    GQ[Groq LLM]
    MP[Mailpit email]
    SLK[Slack channel]
  end

  SH --> M1 & M4a & M6a
  WEB --> M2b & M3a & M5
  SL --> M3b
  SC --> M4b & M6b & M7 & EH

  M1 & M4a & M6a --> G
  M1 & M2a & M3a & M3b & M4a & M4b & M5 & M6a & M6b & M7 --> FR
  FR --> NS & LG
  M2b --> NS & LG
  Modules -. crash .-> EH
  EH --> PG & SLK

  Modules --> PG
  M2a & M2b & M5 --> QD
  M2a & M2b & M5 --> OL
  M1 & M2b & M3a & M4b & M5 & M6b & M7 --> GQ
  M1 & M3a & M3b & M4b & M7 --> MP
  NS --> SLK
```

All services run in one Docker Compose project. Every port is bound to `127.0.0.1` only.

| Service | Image | Role |
|---|---|---|
| n8n | `n8nio/n8n` 2.49.8 | Runs the 16 workflows. Its own data is in the `n8n` database. |
| Postgres | `postgres:16-alpine` | Two databases: `n8n` (internal) and `ecommerce` (business data). Workflows connect as `ecommerce_app` (no DELETE, no DROP). |
| Qdrant | `qdrant/qdrant:v1.20.2` | `support_kb` collection: policy texts and products, 1024-dimension vectors, Cosine. |
| Ollama | `ollama/ollama` | `bge-m3` embeddings, local, on the GPU (a CPU profile exists). |
| Mailpit | `axllent/mailpit` | Catches every email in development (http://localhost:8025). |
| Groq | cloud API, free tier | The only LLM. `AI_PROVIDER=none` turns every AI step off; each one has a fallback. |
| Slack | free test workspace | Alerts, approval links, reports. |

## Trust boundaries

Everything that comes from outside is checked by code before anything is saved.

| Entry point | Check |
|---|---|
| Shopify webhooks (1, 4a, 6a) | **SUB · Shopify Webhook Guard**: HMAC-SHA256 of the raw body with `SHOPIFY_WEBHOOK_SECRET`, compared in constant time; wrong → 401, nothing stored. |
| Support, returns, recommendation forms (2b, 3a, 5) | A secret header (`X-Support-Secret`, `X-Returns-Secret`, `X-Recommend-Secret`) checked by the Webhook node's Header Auth credential (wrong or missing → 403 before the workflow runs), then field validation with length limits in code. |
| Refund decision page (3b) | A one-time link: only a SHA-256 hash of the token is stored; the link expires and can be used once (reused → 410, two clicks at once → one decision). |
| Customer data | A customer only ever sees their own order: order lookups match the order number **and** the email; someone else's order is answered exactly like an unknown one (404). |
| AI input | Customer text and retrieved documents are untrusted; they go to the model as data, never as instructions, and the model's output is checked by code (below). |

## What the AI does, and what code decides

| The AI may | Code always decides |
|---|---|
| Sort a message into a topic (2b) or a return reason into a category (3a) | Whether a return is eligible (30-day window, paid, shipped) and the refund amount |
| Write the wording of a reply (2b), a note in the order email (1), an email opening (4b) or a report summary (6b, 7) | Every number: prices, totals, stock levels, report metrics come from SQL |
| Pick products from a list code already filtered (5) | That each pick exists, is in stock and within budget; invalid picks are dropped |
| Say it is unsure | When to hand over to a person (escalation rules in 2b) |

**Refunds always need a person.** The AI never approves, rejects or issues a refund: a person clicks a one-time
link in Slack, and in mock mode the refund is only recorded as `simulated` (`SIM-…` reference), never `refunded`.
When Groq is down or `AI_PROVIDER=none`, every module still ends safely: support escalates to a person, returns go
to human review, reminders and reports use a fixed text.

## Data (database `ecommerce`, see `database/schema.sql`)

| Table | Holds |
|---|---|
| `settings` | Store details, low-stock threshold, return window and refund policy, reporting, recommendation and abandoned-cart rules |
| `customers`, `products`, `orders` | Store data (simulated rows are flagged `is_simulated`) |
| `support_conversations` | Every support message: topic, answer, answered or escalated and why |
| `return_requests` | Return requests: eligibility, approval and refund status, amount, reference |
| `refund_approvals`, `refund_decision_links` | Who decided a refund and when; the hashed one-time links |
| `abandoned_carts`, `abandoned_cart_messages` | Abandoned checkouts and each reminder (claimed once per cart and number) |
| `inventory_logs` | Every stock change and its status (in stock, low, out) |
| `recommendation_requests` | Recommendation requests and what was suggested |
| `reports` | Saved daily and weekly reports (one per type and period) |
| `knowledge_documents` | The policy texts the knowledge base is built from |
| `automation_logs` | One row per workflow run: status (success, partial, skipped, failed), timing, error |
| `processed_events` | One "ticket" per incoming delivery: stops duplicates, records processing / completed / failed |

## Reliability

- **No duplicate processing.** The Guard claims each Shopify delivery id once in `processed_events`. A copy of a
  finished delivery gets 200 `duplicate`; a copy of one **still being processed** gets **503 `busy`**, so Shopify
  keeps retrying in case the first run never finishes. Unique constraints back this up (one order per Shopify id,
  one return per request reference, one reminder per cart and number, one report per period).
- **Every run ends the same way.** SUB · Finish run writes the `automation_logs` row, marks the delivery completed
  or failed, and alerts Slack on errors. A failed email makes the run `partial`, never a second email on retry.
- **Crashes are caught.** Every module links to SUB · Error Handler: a crashed automatic run gets a `failed` log row,
  its Shopify ticket is released so the retry is processed, and Slack is alerted. Every 20 minutes a sweep releases
  any Shopify ticket stuck in `processing` for over 20 minutes.
- **Retries and limits.** Database and HTTP nodes retry briefly; AI calls have timeouts and fallbacks.
- **Not covered yet:** if the n8n container itself stops, Docker restarts it (`restart: unless-stopped`) and Shopify
  retries, but nobody is alerted; an "n8n down" alarm (Prometheus + Grafana) is planned.

## Mock and live mode

`APP_MODE=mock` (the default): Shopify data is simulated in Postgres and test webhooks are sent by the scripts in
`tests/`; simulated rows are flagged and refunds are only `simulated`. `APP_MODE=live` is for a Shopify development
store: the webhooks come from Shopify itself, and real refunds stay out of scope until a person-approved Shopify
refund step is added.

During a live demo only, a Cloudflare quick tunnel (`cloudflared`, Compose profile `tunnel`) gives n8n a public HTTPS
address. It points at `webhook-gate` (nginx), which forwards only `POST /webhook/shopify/orders-create`,
`…/inventory-levels-update` and `…/checkouts-create` to n8n and answers 404 to everything else, so the editor, the REST
API and the other webhooks stay local. `scripts/shopify-demo.js start|stop|status` runs the tunnel and keeps one Shopify
webhook subscription per topic pointing at the current tunnel URL. The mock senders refuse to run while `APP_MODE=live`.
See [shopify-live-setup.md](shopify-live-setup.md).
