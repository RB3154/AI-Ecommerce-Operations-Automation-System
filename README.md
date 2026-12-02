# AI E-commerce Operations Automation System

An integrated, AI-assisted automation system for an online store, built on **n8n**. It automates order processing, customer support, returns and refunds (with human approval), abandoned-cart recovery, product recommendations, inventory alerts and business reporting.

> Status: **Phase 1 (Foundation) complete.** Business workflows arrive in Phase 2 onward.

## Stack
n8n · PostgreSQL 16 · Qdrant · Mailpit (dev email) · Groq (LLM, free tier) · Shopify (mock mode by default) · Slack · Docker Compose

## Quick start
```bash
cp .env.example .env      # then replace every change-me value
docker compose up -d
```
Then open n8n at http://localhost:5679. The full instructions, including the credentials to create, are in [docs/setup-guide.md](docs/setup-guide.md).

## Project layout
```
docker-compose.yml        all services
database/                 schema.sql, seed.sql, init + reset scripts
mock-data/                simulated store data (single source of truth for the seed)
tests/sample-payloads/    Shopify-shaped webhook bodies for testing
tests/test-results.md     recorded test runs
workflows/modules/        n8n workflow JSON, one per business module
workflows/sub-workflows/  shared helper workflows (webhook guard, Slack, logging)
code-nodes/               the script inside each Code / Postgres node, in run order
ai/                       prompts + knowledge base (from Phase 3)
docs/                     setup guide, architecture, workflow docs
```

## Key design rules
- **No duplicate processing:** unique constraints plus a `processed_events` table make repeated webhooks harmless.
- **Least privilege:** workflows connect as `ecommerce_app`, which can read, insert and update but never delete or drop.
- **Mock mode is honest:** simulated rows are flagged `is_simulated`, and simulated refunds are never marked `refunded`.
- **AI never touches money or numbers:** totals, stock levels and report metrics come from SQL. Refunds need a human.
