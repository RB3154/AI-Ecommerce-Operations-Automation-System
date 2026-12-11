# AI E-commerce Operations Automation System

An online store's back office, automated with **n8n**: orders, customer support, returns and refunds,
abandoned-cart recovery, product recommendations, inventory alerts and business reports. It saves a small team hours
of routine work every day, answers customers in seconds with real order data, and keeps people in charge of anything
involving money. AI (Groq) writes words and sorts messages; every number comes from the database, and every refund
needs a person's click.

> **Status:** all six phases are complete (foundation, 7 modules, AI, reliability, testing and documentation).
> It runs in **mock mode**: Shopify data is simulated in Postgres, emails go to Mailpit, refunds are recorded as
> `simulated`. A Shopify development store can be connected with `APP_MODE=live`.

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

## Tests

| Kind | How to run | What it covers |
|---|---|---|
| Unit tests | `node --test tests/lib/*.test.js tests/journey/*.test.js tests/ai-quality/*.test.js tests/sub-workflows/*.test.js tests/module-*/*.test.js` | Every Code node and SQL query (SQL runs in a transaction that is rolled back); sends nothing |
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
docker-compose.yml        all services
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
