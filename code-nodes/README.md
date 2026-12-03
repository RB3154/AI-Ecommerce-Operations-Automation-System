# Code-node scripts

Every Code node, SQL query and AI prompt used in the n8n workflows, one file per node.
Each folder is one workflow. Files are numbered in the order the nodes run, so a folder reads top to bottom like the workflow.

To use a file: open the matching node in n8n, select all of its code, and paste in the file's contents.

## module-1-order-management/ (workflow: "Module 1 · Order Management")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-and-normalise-order.js` | Validate & normalise order | Code | Checks the order and turns it into one clean `order` object; lists errors and warnings |
| `02-save-customer-and-order.sql` | Save customer + order | Postgres | Finds or creates the customer, inserts the order once (duplicates are ignored) |
| `03-classify-order.js` | Classify order | Code | Fixed rules: ready to fulfil / awaiting payment / needs review; whether to email the customer |
| `04-ai-note-prompts.md` | AI (Groq): write personal note | Basic LLM Chain | The prompt and system message for Groq's personal note |
| `05-check-ai-note.js` | Check AI note (or fallback) | Code | Rejects an unsafe AI note (digits, money, links, promises) and uses a standard one instead |
| `06-build-confirmation-email.js` | Build confirmation email | Code | Builds the email subject, HTML and text from the order data (never from the AI) |
| `07-prepare-slack-message.js` | Prepare Slack message | Code | Builds the team's Slack summary, including whether the email was sent |

`log-entries/`: one Code node per ending of the workflow, each building the row for **SUB · Log Automation Event**:

| File | n8n node | Runs after |
|---|---|---|
| `rejected.js` | Log entry: rejected | Respond 401 Unauthorized |
| `duplicate-webhook.js` | Log entry: duplicate webhook | Respond 200 (duplicate) |
| `invalid-payload.js` | Log entry: invalid payload | Respond 400 Bad Request |
| `db-failure.js` | Log entry: DB failure | Respond 500 (retry later) |
| `duplicate-order.js` | Log entry: duplicate order | Respond 200 (order already stored) |
| `processed.js` | Log entry: processed | Slack: new order |

## module-6a-inventory-update/ (workflow: "Module 6a · Inventory Update")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-inventory-update.js` | Validate inventory update | Code | Checks the `inventory_levels/update` body (item ID, new stock level) before anything is stored |
| `02-save-stock-level.sql` | Save stock level | Postgres | Finds the product, saves the new quantity, writes an `inventory_logs` row, returns old and new status |
| `03-decide-alert.js` | Decide alert | Code | Alerts only when the status changes (low / out / back in stock) and writes the Slack text |

`log-entries/`: one Code node per ending, each building the row for **SUB · Log Automation Event**:

| File | n8n node | Runs after |
|---|---|---|
| `rejected.js` | Log entry: rejected | Respond 401 Unauthorized |
| `duplicate-webhook.js` | Log entry: duplicate webhook | Respond 200 (duplicate) |
| `invalid-payload.js` | Log entry: invalid payload | Respond 400 Bad Request |
| `db-failure.js` | Log entry: DB failure | Respond 500 (retry later) |
| `unknown-product.js` | Log entry: unknown product | Respond 200 (unknown product) |
| `processed.js` | Log entry: processed | Slack: inventory alert, or the false output of Alert needed? |

## module-6b-daily-inventory-report/ (workflow: "Module 6b · Daily Inventory Report")

Starts from **Every day at 09:00** (Schedule Trigger) or **Run now (manual test)** (Manual Trigger, used for testing).

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-get-inventory-snapshot.sql` | Get inventory snapshot | Postgres | Every number in the report: status counts, out/low/watch lists, 24-hour changes, 7-day sales pace |
| `02-build-report-facts.js` | Build report facts | Code | Tidies the SQL result and writes the facts the AI may read |
| `03-ai-summary-prompts.md` | AI (Groq): write summary | Basic LLM Chain | Prompt and system message: 2 to 4 sentences, words only |
| `04-check-ai-summary.js` | Check AI summary (or fallback) | Code | Rejects AI text with digits, money, links or markup and uses a code-written summary instead |
| `05-build-slack-report.js` | Build Slack report | Code | Builds the daily report from the SQL numbers plus the checked summary |

`log-entries/`:

| File | n8n node | Runs after |
|---|---|---|
| `report-sent.js` | Log entry: report sent | Slack: daily report |
| `db-failure.js` | Log entry: DB failure | Error output of Get inventory snapshot |

## module-7-business-report/ (workflow: "Module 7 · Business Report")

Starts from **Every day at 09:15** (daily report on yesterday), **Every Monday at 09:30** (weekly report on last Monday to Sunday) or **Run now (manual test)**. Tests are in `tests/module-7/` (`node --test "tests/module-7/*.test.js"` and `bash tests/module-7/run-sql-test.sh …`).

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-set-report-period.js` | Set report period | Code | Daily or weekly, and the period plus the one before it, in India time |
| `02-get-business-metrics.sql` | Get business metrics | Postgres | Every number in the report, for this period and the previous one, plus stock, incomplete records, store and owner email |
| `03-build-report-facts.js` | Build report facts | Code | Up / down / same / new for each metric, and the facts the AI may read |
| `04-ai-summary-prompts.md` | AI (Groq): write summary | Basic LLM Chain | Prompt and system message: 2 to 4 sentences, words only, trends in the right direction |
| `05-check-ai-summary.js` | Check AI summary (or fallback) | Code | Rejects AI text with numbers, money, a missing out-of-stock product or a trend in the wrong direction; writes a plain summary instead |
| `06-save-report.sql` | Save report | Postgres | Saves the report before sending; returns `is_new = false` when the period was already reported |
| `07-build-email.js` | Build email | Code | The owner's email (HTML + text, every value escaped) and the one-line Slack ping |

Not in a file: **AI turned on?** (If), **Report is new?** (If on `is_new`), **Send report email** (Send Email, Mailpit SMTP), **Slack ping message** (Edit Fields: `text` = the ping), the Execute Sub-workflow nodes.

Never write a dollar sign followed by a number inside these SQL comments: n8n fills in query parameters everywhere, comments included.

`log-entries/`:

| File | n8n node | Runs after |
|---|---|---|
| `report-sent.js` | Log entry: report sent | Slack: report ping (`success`, or `partial` if the email or Slack failed) |
| `already-sent.js` | Log entry: already sent | The false output of Report is new? (`skipped_duplicate`) |
| `db-failure.js` | Log entry: DB failure | Error output of Get business metrics or Save report (`failed`) |

## sub-shopify-webhook-guard/ (workflow: "SUB · Shopify Webhook Guard")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-verify-shopify-signature.js` | Verify Shopify signature | Code | Recomputes Shopify's HMAC signature from the raw body and compares it |
| `02-claim-webhook-id.sql` | Claim webhook ID (idempotency) | Postgres | Records the delivery ID in `processed_events` and reports whether it was seen before |
| `03-decide-verdict.js` | Decide verdict | Code | One answer for the caller: `process`, `duplicate` or `rejected` |

## sub-log-automation-event/ (workflow: "SUB · Log Automation Event")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-write-log-and-close-event.sql` | Write log + close event | Postgres | Writes one row to `automation_logs` and marks the delivery completed or failed |

## sub-notify-slack/ (workflow: "SUB · Notify Slack")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-report-result.js` | Report result | Code | Turns Slack's reply into `slack_ok` / `slack_error` for the caller |

Query parameters for the Postgres nodes are written at the top of each `.sql` file.
