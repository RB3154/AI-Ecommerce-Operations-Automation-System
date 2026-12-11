# AI E-commerce Operations Automation System

An online store's back office, automated with **n8n**: orders, customer support, returns and refunds,
abandoned-cart recovery, product recommendations, inventory alerts and business reports. It saves a small team hours
of routine work every day, answers customers in seconds with real order data, and keeps people in charge of anything
involving money. AI (Groq) writes words and sorts messages; every number comes from the database, and every refund
needs a person's click.

> **Status:** all six phases are complete (foundation, 7 modules, AI, reliability, testing and documentation).
> It runs in **mock mode**: Shopify data is simulated in Postgres, emails go to Mailpit, refunds are recorded as
> `simulated`. A Shopify development store can be connected with `APP_MODE=live`
> through a demo-only tunnel that exposes just the Shopify webhooks ([setup and runbook](docs/shopify-live-setup.md)).

## What it automates

| Module | What it does | Started by | AI's role (checked by code) |
|---|---|---|---|
| 1 Order Management | Saves each new order once, sorts it, emails the customer, tells the team | Shopify `orders/create` webhook | Writes one friendly sentence for the email |
| 2 AI Customer Support | Answers order, product and policy questions with real data; hands the rest to a person | Website message | Sorts the message, writes the reply from tools and the knowledge base |
| 3 Returns & Refunds | Checks a return against the rules, then a person approves or rejects with a one-time link | Website form, Slack link | Sorts the return reason only; never decides money |
| 4 Abandoned Cart Recovery | Remembers left carts and sends at most 2 reminders, only with consent | Shopify `checkouts/create` webhook, every 6 hours | Writes the email's opening line |
| 5 Product Recommendations | Suggests up to 3 real, in-stock products within budget | Website request | Reads preferences, picks from a list it sees without prices |
| 6 Inventory | Keeps stock current, alerts on low / out / back in stock, daily stock report | Shopify `inventory_levels/update` webhook, daily | Writes the report's summary sentences |
| 7 Business Report | Daily and weekly owner report: sales, returns, refunds, carts, support, stock | Daily and weekly schedule | Writes the summary sentences |

Plus five shared sub-workflows: **Shopify Webhook Guard** (signature + no duplicates), **Finish run** (log + alert),
**Notify Slack**, **Log Automation Event** and **Error Handler** (catches crashes, frees stuck deliveries).

## Architecture

```mermaid
flowchart LR
  T[Shopify webhooks<br/>website forms<br/>Slack links<br/>schedules] --> W[n8n: 11 workflows<br/>+ 5 sub-workflows]
  W --> PG[(Postgres)]
  W --> QD[(Qdrant + Ollama<br/>knowledge base)]
  W --> GQ[Groq AI]
  W --> MP[Email]
  W --> SL[Slack]
  W -. crash .-> EH[Error Handler] --> SL
```

Full diagram, trust boundaries and the AI-versus-code rules: [docs/architecture.md](docs/architecture.md).
Each workflow step by step: [docs/workflow-documentation.md](docs/workflow-documentation.md).

**Stack:** n8n 2.49 · PostgreSQL 16 · Qdrant 1.20 · Ollama (bge-m3 embeddings) · Groq (`openai/gpt-oss-20b`, free
tier) · Mailpit · Slack · Docker Compose.

## Quick start

```bash
cp .env.example .env      # then replace every change-me value with a random string
docker compose up -d      # Postgres, n8n, Qdrant, Ollama, Mailpit
```

Then open n8n at http://localhost:5679, create the credentials, and import and publish the workflows: the full steps
are in [docs/setup-guide.md](docs/setup-guide.md) (it also covers deploying to a server).

## See it work

```bash
node tests/journey/run-journey.js
```

One made-up customer orders a pair of running shoes (₹2,499), asks "Where is my order?", returns them, and you approve
the refund in Slack; the script checks every step in the database and Mailpit, and that the day's report numbers went
up. More demos, one per module: [docs/demo-scenarios.md](docs/demo-scenarios.md).

## Screenshots

Taken on 11 Dec 2026 from the running system, using the customer journey above (order #97338484, mock data, simulated
refund). Click any image for full size.

| | |
|---|---|
| **Architecture:** triggers, 11 modules, 5 shared sub-workflows, services<br>[![Architecture](docs/screenshots/01-architecture.png)](docs/screenshots/01-architecture.png) | **The journey, step 3 (return):** from the teaching artifact<br>[![System map](docs/screenshots/02-system-map-return.png)](docs/screenshots/02-system-map-return.png) |
| **n8n:** all 16 workflows, 15 published (2a runs by hand)<br>[![Workflow list](docs/screenshots/03-n8n-workflow-list.png)](docs/screenshots/03-n8n-workflow-list.png) | **Module 1 · Order Management:** numbered stages, every ending wired to one reply<br>[![Module 1](docs/screenshots/04-canvas-module-1-orders.png)](docs/screenshots/04-canvas-module-1-orders.png) |
| **A real run:** the journey order, path in green, 1.7 s<br>[![Execution](docs/screenshots/05-execution-journey-order.png)](docs/screenshots/05-execution-journey-order.png) | **Module 2b · AI Customer Support:** classifier, agent with 3 read-only tools, code reply check, hand-over to a person<br>[![Module 2b](docs/screenshots/06-canvas-module-2b-ai-support.png)](docs/screenshots/06-canvas-module-2b-ai-support.png) |
| **Module 3a · Returns:** code applies the rules, AI only sorts the reason, one-time approval link<br>[![Module 3a](docs/screenshots/07-canvas-module-3a-returns.png)](docs/screenshots/07-canvas-module-3a-returns.png) | **SUB · Error Handler:** crash path plus the 20-minute sweep<br>[![Error handler](docs/screenshots/08-canvas-error-handler.png)](docs/screenshots/08-canvas-error-handler.png) |
| **Mailpit:** the journey's three emails<br>[![Mailpit](docs/screenshots/09-mailpit-journey-emails.png)](docs/screenshots/09-mailpit-journey-emails.png) | **Order confirmation:** marked as a simulated order<br>[![Order email](docs/screenshots/10-order-confirmation-email.png)](docs/screenshots/10-order-confirmation-email.png) |
| **Refund approved by a person:** simulated refund reference<br>[![Refund email](docs/screenshots/11-refund-approved-email.png)](docs/screenshots/11-refund-approved-email.png) | **Used or fake approval link:** refused (HTTP 410)<br>[![Link not valid](docs/screenshots/12-refund-link-no-longer-valid.png)](docs/screenshots/12-refund-link-no-longer-valid.png) |
| **Langfuse: a support answer, word for word:** question in, reply out, tagged `answered`, email masked<br>[![Langfuse trace](docs/screenshots/13-langfuse-2b-trace.png)](docs/screenshots/13-langfuse-2b-trace.png) | **Langfuse: what the AI read:** the 4 knowledge-base chunks behind that answer, in ranking order<br>[![Langfuse chunks](docs/screenshots/14-langfuse-2b-chunks.png)](docs/screenshots/14-langfuse-2b-chunks.png) |
| **Real Shopify store (live mode):** order #1002 placed in a Shopify development store, delivered through the demo tunnel, signature-checked, saved as `is_simulated = false`; only Name + Email were granted, so the address shows the country alone<br>[![Live Shopify order email](docs/screenshots/15-live-shopify-order-email.png)](docs/screenshots/15-live-shopify-order-email.png) | |

## Tests

| Kind | How to run | What it covers |
|---|---|---|
| Unit tests | `node --test tests/lib/*.test.js tests/journey/*.test.js tests/ai-quality/*.test.js tests/sub-workflows/*.test.js tests/module-*/*.test.js tests/shopify-live/*.test.js` | Every Code node and SQL query (SQL runs in a transaction that is rolled back); sends nothing |
| Customer journey | `node tests/journey/run-journey.js` | Modules 1 → 2b → 3a → 3b → 7 working together |
| AI question set | `node tests/ai-quality/run-ai-quality.js` | 15 fixed support questions: routing and safety must pass, content is scored |
| End-to-end runs | `tests/send_webhook.py`, `tests/module-*/send_*.py` | Each module against the live workflows; results in [tests/test-results.md](tests/test-results.md) |
| Editor tests | `manual test cases/` (local only) | Hand tests in the n8n editor reaching every ending |

Every test scenario from the spec and where it is tested: [tests/test-cases.md](tests/test-cases.md).

## Safety rules

- **No duplicate processing:** every Shopify delivery is claimed once; a repeat gets `duplicate`, a repeat of one
  still being processed gets `503 busy` so Shopify tries again; unique constraints back this up.
- **Checked at the door:** Shopify signatures (HMAC), secret headers on the forms, one-time hashed refund links.
- **Customers see only their own data:** order lookups need the order number and the email to match.
- **AI never touches money or numbers:** prices, totals, stock and report figures come from SQL; AI output is checked
  by code and replaced by a fixed text if it fails. Refunds always need a person.
- **Honest mock mode:** simulated rows are flagged `is_simulated`; simulated refunds are never marked `refunded`.
- **Least privilege:** workflows connect as `ecommerce_app` (no DELETE, no DROP); secrets live only in `.env` and n8n
  credentials; every service port is bound to `127.0.0.1`.

## Project layout

```
docker-compose.yml        all services (+ profile "tunnel" for the live Shopify demo)
infra/                    webhook-gate config for the live Shopify demo
scripts/                  live Shopify demo, knowledge-base helpers
database/                 schema.sql, seed.sql, migrations, init + reset scripts
mock-data/                simulated store data (the seed's single source)
workflows/modules/        n8n workflow exports, one per module
workflows/sub-workflows/  shared helper workflows
code-nodes/               the script inside each Code / Postgres node and each AI prompt, in run order
ai/                       prompt index and the knowledge-base texts
tests/                    unit tests, journey, AI question set, sample payloads, recorded results
docs/                     setup and deployment, architecture, workflow docs, demo scenarios
artifacts/                illustrated walk-throughs of each phase
```
