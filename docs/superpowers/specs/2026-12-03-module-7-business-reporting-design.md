# Module 7 · Business Notifications and Reporting: design

Date: 2026-12-03. Status: draft for approval. Spec source: `N8N PROJECT 2.pdf`, Module 7 and the Reporting test cases in section 12.

## Intent

Give the store owner an automated overview of the shop (orders, sales, returns, refunds, abandoned checkouts, stock alerts, support questions) without collecting it by hand. It runs on its own every day and every week. Every number comes from SQL; the AI only explains trends in words; every report is stored for history.

This is a learning and portfolio project: the user hand-builds the workflow in the n8n editor, stage by stage, as with Modules 1, 6a and 6b.

## Goals

- One daily report (yesterday) and one weekly report (last Monday to Sunday), each compared with the period before it.
- The spec's metrics: total orders, total sales, average order value, completed orders, pending orders, return requests, refund amounts, abandoned checkouts, inventory alerts, customer support queries.
- A short AI explanation of the important changes, checked before use, with a code-written fallback.
- Full report by email to the owner (Mailpit in development), plus a one-line Slack ping.
- Every report saved in the `reports` table. A period is reported once only.
- Pass the spec's Reporting tests: daily report, weekly report, empty data period, missing or incomplete records.

## Non-goals

- No dashboard or charts. The email is the report.
- No PDF or CSV attachment.
- No new metrics beyond the spec's list (no per-product sales ranking, no customer analysis).
- Returns, refunds, support and abandoned carts are only read here. Their own workflows are Phases 3 and 4.

## Anti-goals (a failure even if it "works")

- Any number that was written by the AI, or that does not match the database.
- The owner getting two emails for the same period.
- A report that hides a problem. If data is missing, it says so; it never invents a value.
- Mock figures presented as real Shopify data. Every report is marked SIMULATED while `APP_MODE=mock`.

## Constraints (from the project)

- n8n, hand-built by the user. Code files live in `code-nodes/module-7-business-report/NN-name.ext`, and the export lives in `workflows/modules/`.
- Postgres `ecommerce` database, using the `ecommerce_app` role (SELECT, INSERT and UPDATE only).
- Groq through the same Basic LLM Chain + Groq Chat Model setup as Module 1 and 6b. `AI_PROVIDER=none` must skip the AI.
- Reuse the existing sub-workflows: `SUB · Notify Slack` and `SUB · Log Automation Event`. Reuse the Mailpit SMTP credential from Module 1.
- No `{{ }}` inside SQL comments (n8n evaluates them).
- Time zone: Asia/Kolkata (`GENERIC_TIMEZONE`).

## Approaches considered

| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | One workflow, two schedule triggers, shared steps; only the time window differs | Same shape as 6b, no duplication | **Chosen by the user** |
| B | A, with the metrics query moved into a sub-workflow | Reuse with no second caller: extra wiring for no gain | Rejected |
| C | Two separate workflows, daily and weekly | Every step twice, so fixes must be made twice; breaks the spec's reuse rule | Rejected |

## Decisions made by the user

- Daily **and** weekly reports, in one workflow (approach A).
- Delivery: **email** (the full report) **plus a short Slack ping**.
- **Add more mock data**, so the reports have realistic numbers and trends.

## Design

### Workflow: `Module 7 · Business Report`

```
Every day at 09:15 ──┐
Every Monday 09:30 ──┼─► Set report period ─► Get business metrics (SQL) ─┬─► Build report facts ─► AI turned on? ─► AI (Groq) ─► Check AI summary (or fallback)
Run now (manual) ────┘                                                    └─(error)─► Log: DB failure
   ─► Save report (INSERT … ON CONFLICT DO NOTHING) ─┬─(new row)─► Build email ─► Send report email ─► Slack: report ping ─► Log: report sent
                                                      └─(no row)──► Log: already sent (skipped_duplicate)
```

1. **Triggers.** Daily at 09:15 (after 6b at 09:00). Weekly on Mondays at 09:30. A Manual Trigger, "Run now (manual test)", so tests can run with `n8n execute` as in 6b.
2. **Set report period** (Code). Works out `report_type`, `period_start`, `period_end`, `prev_start` and `prev_end` as **calendar periods in Asia/Kolkata**:
   - daily = yesterday 00:00 to today 00:00
   - weekly = last Monday 00:00 to this Monday 00:00
   - the previous period is the same length, immediately before.

   A daily trigger produces `daily` and the weekly trigger produces `weekly`. The manual trigger defaults to `daily`, and the env vars `REPORT_TYPE` and `REPORT_DATE` override this for one CLI test run (passed with `-e`, so no restart is needed). Calendar periods (not "the last 24 hours") make `period_start` the same on a re-run, which is what the duplicate guard relies on.
3. **Get business metrics** (Postgres, one query, parameters = the four timestamps). Returns one JSON object with `current` and `previous` blocks plus `inventory`:
   - orders: total, completed (`fulfilled`), pending (not fulfilled, not voided, not refunded), voided/refunded counted separately
   - total sales = sum of `total_amount` excluding `voided` and `refunded` (the same rule as 6b's sales pace)
   - average order value = sales ÷ counted orders, or **null** when there are no orders (never 0 and never a divide-by-zero error)
   - return requests created in the period
   - refund amount = sum of `refund_amount` on return requests whose `refund_status` is `refunded` or `simulated`, updated in the period
   - abandoned checkouts created in the period, and how many are still recoverable (`pending` / `contacted`)
   - support queries created in the period, and how many were `escalated`
   - inventory alerts *now* (out of stock / low stock, from `product_stock_status`), not compared with a previous period
   - **data quality**: counts of incomplete records seen, for example orders with no customer and refunded returns with no amount. These are reported, not hidden.

   Settings: Retry On Fail on; On Error = continue (error output) → DB-failure log.
4. **Build report facts** (Code). Computes each change versus the previous period (difference and %, with "new" when the previous value is 0 and "no change" when they are equal) and the direction (up, down, same). This is the only place numbers are compared, and it is code, not AI. It writes plain fact sentences for the AI, gives the direction of each metric in words, and adds `is_simulated`.
5. **AI turned on? → AI (Groq): write summary.** The same setup as 6b. The prompt asks for 2–4 sentences on the most important observations (sales trend, things needing attention such as stock, recoverable carts and escalations), with no quantities in digits or words. The facts are data, not instructions.
6. **Check AI summary (or fallback)** (Code). 6b's rules (no digits outside names, no number words, no money, no links or markup, length 40–800) **plus**:
   - if the summary describes sales or orders as going up or down, the direction must match the facts
   - it must mention any out-of-stock product.

   On failure, Groq off or Groq error → a code-written summary. Output: `summary`, `ai_status`, `ai_problems`.
7. **Save report** (Postgres). `INSERT INTO reports (report_type, period_start, period_end, metrics, ai_summary) … ON CONFLICT (report_type, period_start) DO NOTHING RETURNING id`. One row back = new report, so continue. No row = this period was already reported, so log `skipped_duplicate` and stop **before** sending anything. The report is saved *before* it is sent, so a double run can never email twice.
8. **Build email** (Code). An HTML email that is readable in Mailpit:
   - subject: `Daily operations report: 2 Dec 2026 (SIMULATED)`
   - a metrics table: metric, this period, previous, change
   - the attention section (stock, carts, escalations)
   - the summary, labelled "written by AI, checked" or "standard text"
   - a data-quality note when there are incomplete records
   - a footer with the report ID.

   All values escaped. A plain-text version is included too.
9. **Send report email** (Send Email node, the Mailpit SMTP credential, From = the store address in `settings.store` (as Module 1), To = `settings.reporting.owner_email`). Retry on; on error continue.
10. **Slack: report ping** (`SUB · Notify Slack`). One line, for example `📊 Daily report (2 Dec) emailed: 3 orders · ₹7,446 sales · 3 out of stock` (+ SIMULATED).
11. **Log: report sent** (`SUB · Log Automation Event`), `workflow_name = business-report`, `event_type = schedule/daily` or `schedule/weekly`:
    - **success** when both the email and Slack worked
    - **partial** when either failed (the report is still saved in `reports`).

### Endings

| Ending | Email | Slack | `reports` row | Log status |
|---|---|---|---|---|
| Report sent | sent | ping | new | success |
| Email or Slack failed | maybe | maybe | new | partial |
| Period already reported | not sent | not sent | unchanged | skipped_duplicate |
| Database query failed | not sent | not sent | none | failed |
| Empty period | sent ("no orders in this period") | ping | new | success |

### Extra mock data

- New orders, return requests, support conversations and abandoned carts covering about the last 21 days, all with `is_simulated = true`:
  - orders: roughly 1–4 a day, mixed payment and fulfilment statuses, a couple refunded and one voided
  - return requests: a handful, some with simulated refunds
  - support conversations: around 10–15, a few escalated
  - abandoned carts: 2–3 more.
- Timestamps use `hours_ago`, as the existing mock data does, so the data always covers the last three weeks after a reset.
- Stored as JSON in `mock-data/` (the single source of truth): new orders go into `orders.json`, plus new files `return-requests.json` and `support-history.json`. They are loaded by `database/seed.sql`, which gets new sections and the existing count check. `support-queries.json` stays as Phase 3 test input and is not seeded.
- The data should give the weekly report a visible trend versus the week before (for example, more orders this week), and include at least one incomplete record for the data-quality test.
- Side effects:
  - 6b's 14-day watch list will start listing products.
  - Numbers recorded in older test results will no longer match a fresh reset. Those results stay as a history of their own runs.

### Tests (to record in `tests/test-results.md`)

1. Daily report, AI on: a row in `reports`, the email in Mailpit, the Slack ping, log `success`. Numbers checked against independent SQL.
2. Weekly report (`REPORT_TYPE=weekly`): a 7-day window, compared with the week before.
3. Duplicate: run test 1 again. Expect `skipped_duplicate`, no second email.
4. Empty period (`REPORT_DATE` set to a day with no data): zeros, average order value shown as "–", a "no orders" line in the email, no crash.
5. Missing or incomplete records: an order with no customer and a refunded return with no amount appear in the data-quality note, and the totals are still correct.
6. AI off (`AI_PROVIDER=none`): standard summary.
7. AI check: a sample bad summary (wrong direction, number words) is rejected (tested against the Code node logic).
8. Database failure (temporarily revoke SELECT, then grant it back): log `failed`, no email.

## Calls made by Claude (please check)

- Schedule times: 09:15 daily, Monday 09:30 weekly, Asia/Kolkata.
- Periods are calendar days or weeks in Indian time, not rolling windows.
- Definitions: sales exclude voided and refunded orders; "completed" = fulfilled; "pending" = not fulfilled and not voided or refunded; refunds counted from return requests.
- Inventory alerts are a "right now" figure and are not compared with the previous period.
- The owner's address lives in a new `settings` row, `reporting` = `{"owner_email": "owner@mock-store.local"}`, seeded by `seed.sql`. It is not an env var, because adding an env var to the n8n container would need a restart. The metrics query returns it alongside the store name and address.
- Save the report before sending. Trade-off: if the email fails, re-running will not resend it. The log says `partial` and the report stays in `reports`. A resend option can be added later if wanted.
- `REPORT_TYPE` and `REPORT_DATE` env overrides exist for testing only. Because the 09:15 schedule may already have reported yesterday, manual test runs normally set `REPORT_DATE` to an unreported day; otherwise they correctly end as `skipped_duplicate`.
- On Mondays the owner gets two emails (the daily one and the weekly one). That is intended.

## Left to the builder

- Exact SQL and its layout, the email's HTML styling, and the exact mock rows (within the outline above).
- Stage split for hand-building, likely:
  0. extra mock data (done by Claude first, so every stage has data to show)
  1. triggers + period + metrics query + DB-failure log
  2. facts + AI + check
  3. save + email + Slack + logs
