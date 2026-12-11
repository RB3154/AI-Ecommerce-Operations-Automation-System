# Workflows

Exports of the n8n workflows as built and tested in the editor. The script inside each Code and Postgres node is also kept as a separate file in [`code-nodes/`](../code-nodes/README.md), in the same order as the nodes run.

```
workflows/
├── modules/          one workflow per business module (each has its own trigger)
└── sub-workflows/    shared helpers that modules call with an Execute Sub-workflow node
```

## modules/

| File | n8n workflow | ID | Trigger | Calls |
|---|---|---|---|---|
| `module-1-order-management.json` | Module 1 · Order Management | `BXXFRoAGW2ISqNjw` | Webhook `POST /webhook/shopify/orders-create` | Guard, Notify Slack, Finish run |
| `module-2a-build-knowledge-base.json` | Module 2a · Build Knowledge Base | `m2aKnowledgeBas1` | Manual "Rebuild knowledge base" (rebuilds Qdrant `support_kb` with Ollama bge-m3) | Finish run |
| `module-2b-ai-customer-support.json` | Module 2b · AI Customer Support | `m2bSupportFlow01` | Webhook `POST /webhook/support/message` (header `X-Support-Secret`) | Notify Slack, Log; reads Qdrant `support_kb` + Ollama `bge-m3` |
| `module-3a-return-requests.json` | Module 3a · Return requests | `m3aReturnsFlow01` | Webhook `POST /webhook/return-requests` (header `X-Returns-Secret`) | Notify Slack, Finish run; Groq; sends email via Mailpit SMTP |
| `module-3b-refund-decision.json` | Module 3b · Refund decision | `m3bRefundDecide1` | Webhooks `GET` + `POST /webhook/refund-decision` (one-time token in the link, no header) | Notify Slack, Finish run; sends email via Mailpit SMTP |
| `module-4a-cart-received.json` | Module 4a · Cart received | `m4aCartReceived1` | Webhook `POST /webhook/shopify/checkouts-create` (Shopify `checkouts/create`) | Guard, Finish run (no email) |
| `module-4b-recovery-check.json` | Module 4b · Recovery check | `m4bCartRecover01` | Schedule, every 6 hours (Asia/Kolkata); also a manual "Run now" trigger | Finish run; Groq; sends email via Mailpit SMTP |
| `module-5-product-recommendations.json` | Module 5 · Product Recommendations | `m5RecommendFlw01` | Webhook `POST /webhook/product-recommendations` (header `X-Recommend-Secret`) | Finish run; reads Qdrant `support_kb` + Ollama `bge-m3` (read-only) |
| `module-6a-inventory-update.json` | Module 6a · Inventory Update | `7utvIInyxWOTKjfS` | Webhook `POST /webhook/shopify/inventory-levels-update` | Guard, Notify Slack, Finish run |
| `module-6b-daily-inventory-report.json` | Module 6b · Daily Inventory Report | `8Fo5Dhrh85jF2IyT` | Schedule, every day 09:00 (Asia/Kolkata); also a manual "Run now" trigger | Notify Slack, Finish run |
| `module-7-business-report.json` | Module 7 · Business Report | `m7BizReportFlow1` | Schedule, every day 09:15 (daily) and Monday 09:30 (weekly), Asia/Kolkata; also "Run now" | Notify Slack, Finish run; sends email via Mailpit SMTP |

## sub-workflows/

| File | n8n workflow | ID | What it does |
|---|---|---|---|
| `sub-shopify-webhook-guard.json` | SUB · Shopify Webhook Guard | `MAIbciX6PaG4JlFj` | Verifies the Shopify signature and catches repeated deliveries; answers `process`, `duplicate` or `rejected` |
| `sub-log-automation-event.json` | SUB · Log Automation Event | `MSAn7N1X66i3Jk9K` | Writes one row to `automation_logs` and marks the delivery completed or failed |
| `sub-notify-slack.json` | SUB · Notify Slack | `P6XQfciNsSq2ISqv` | Posts a message to the Slack channel and reports `slack_ok` / `slack_error` |
| `sub-error-handler.json` | SUB · Error Handler | `subErrorHandler1` | Phase 5 safety net. Error Trigger: when a linked module's automatic run crashes, writes a `failed` log row, releases that run's Shopify ticket so Shopify's retry is processed, and alerts Slack. Schedule every 20 minutes: releases Shopify tickets stuck in `processing` over 20 minutes. Every module links to it (Settings → Error workflow) |
| `sub-finish-run.json` | SUB · Finish run | `subFinishRun0001` | End of every module run: a Switch on `outcome` logs the ending, and for errors alerts Slack first. Calls SUB · Notify Slack and SUB · Log Automation Event, so import and publish it after those two |

## Importing

Import the **sub-workflows first**, then the modules, and publish in the same order (n8n refuses to publish a workflow that calls an unpublished sub-workflow). The commands are in [docs/setup-guide.md](../docs/setup-guide.md#4-import-and-publish-the-workflows-phase-2), step 4.

The IDs above are fixed: a module finds its sub-workflows by ID, so import with the CLI (which keeps them), not the editor's *Import from file*.

## Naming

- Modules: `module-<number>-<name>.json`, matching the spec's module numbers and the folder names in `code-nodes/`.
- Sub-workflows: `sub-<name>.json`, matching the `SUB · …` name in n8n.
