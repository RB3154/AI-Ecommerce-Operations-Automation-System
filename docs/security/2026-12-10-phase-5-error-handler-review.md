# Differential security review: Phase 5 central error handler

Date: 2026-12-10 · Reviewer: Claude (Trail of Bits `differential-review` method, self-review; no subagent) ·
Scope: uncommitted working tree vs HEAD `135a092` (+ the Module 4 commit). Size: SMALL → DEEP review of every changed file.

## Changed files and risk

| File | Change | Risk |
|---|---|---|
| `code-nodes/sub-shopify-webhook-guard/02-claim-webhook-id.sql` | 4th param, stores `execution_reference`; on conflict overwrites it only when the prior status was `failed` | **HIGH** (idempotency guard) |
| `code-nodes/sub-shopify-webhook-guard/01-verify-shopify-signature.js` | passes `caller_execution_id` through | MEDIUM |
| `code-nodes/sub-shopify-webhook-guard/00-caller-add-run-number.js` (new, in Modules 1, 4a, 6a) | adds `caller_execution_id = $execution.id`, keeps binary | MEDIUM |
| `code-nodes/sub-error-handler/*` (new) | crash description, record + release SQL, sweep SQL, alert text | **HIGH** (changes ticket state) |
| `database/migrations/2026-12-10-phase-5-error-handler.sql`, `schema.sql` | nullable column + partial index | LOW |
| 11 module exports | `settings.errorWorkflow` only (+ the new node in 1/4a/6a) | LOW |

No security code was removed: the signature check, the `signature_ok` gate on the INSERT and the
processing/completed/failed state logic of the claim are unchanged (diff: 14 lines, additions only plus the
SET list). Blast radius of the claim change: 3 callers (Modules 1, 4a, 6a), all covered by tests and an e2e run.

## Checked and not a problem (false positives ruled out)

1. **Can a sender forge `caller_execution_id` to get another run's ticket released?** No. The Webhook item
   puts the sender's data under `json.body`/`json.headers`, never at the top level, and "Add run number"
   overwrites `json.caller_execution_id` with `$execution.id` anyway (test `add run number: keeps json and
   binary, adds caller_execution_id`). The value is also only used to *label* a ticket; releasing needs n8n to
   report that run as crashed.
2. **Can the Error Handler be started from outside?** No. Its triggers are the Error Trigger (started only by
   n8n for a linked workflow's failed run) and a Schedule. No webhook.
3. **Could the instant release free a ticket of a run that is still working?** No. It matches the crashed run's
   own execution id and `status = 'processing'` (test `record: releases only the crashed run's ticket`).
   Execution ids are unique per n8n instance.
4. **SQL injection:** every value goes in as a query parameter; the details JSON is built with
   `JSON.stringify` and cast to `jsonb`. The sweep has no inputs.
5. **A released ticket after the business change was already saved → a duplicate order/cart/stock change on
   Shopify's retry?** No for today's three modules: each has its own business-level duplicate check
   (`orders.shopify_order_id` UNIQUE, `abandoned_carts.checkout_id` ON CONFLICT DO NOTHING,
   `inventory_logs.source_event_id` ON CONFLICT DO NOTHING), and a retry that finds the row already saved
   takes the duplicate ending (no second email/alert). This was already relied on before Phase 5 (a `failed`
   ticket was always allowed to retry). See I2.

## Findings

### L1 · Low · The sweep is not limited to Shopify tickets — **FIXED 2026-12-10 (approved)**
- **Where:** `code-nodes/sub-error-handler/04-sweep-release.sql` (WHERE clause).
- **What:** it releases *any* `processed_events` row stuck in `processing`, whatever its `source`. Today only
  `source = 'shopify'` rows exist (only the Guard writes the table), so there is no impact now.
- **Why it matters:** `source` is designed for other senders (`support_form`, `returns_form`, …). A future
  workflow that uses the table and legitimately runs longer than 20 minutes would have its ticket released
  mid-run, letting a duplicate through.
- **Fix:** add `AND source = 'shopify'` (the design and the alert text already say "Shopify deliveries"), with a
  test that a 25-minute-old non-Shopify row is left alone.

### L2 · Low · Slack special mentions in error text are not neutralised — **FIXED 2026-12-10 (approved)**
- **Where:** `code-nodes/sub-error-handler/03-build-alert.js` (the error message goes into the Slack text).
- **What:** Slack turns `<!channel>`, `<!here>`, `<@U…>` and `<http://…|text>` in a message's text into real
  pings and links. An error message can contain outside text (for example a node error that quotes part of a
  received request), so a crafted delivery that makes a node fail could ping the whole channel or show a
  disguised link. Same pattern exists in SUB · Finish run's alerts (pre-existing).
- **Exploitability:** low; the sender needs a valid Shopify signature to get past the Guard for the Shopify
  workflows, and a crash whose message echoes their text.
- **Fix:** escape `&`, `<`, `>` (Slack's documented escaping) in the error text before building the alert, with a
  test. (Applying the same to SUB · Finish run is a separate, optional change.)

### I1 · Informational · Postgres errors can contain more than emails
- Postgres constraint errors include `Failing row contains (…)` with the row's values (names, addresses). The
  handler masks emails and cuts the text to 300 characters, but other personal data in such a row would reach
  `automation_logs` and Slack. Same as SUB · Finish run today (pre-existing). Options: drop the
  `Failing row contains …` part, or log only the first sentence. Not changed without approval.

### I2 · Informational · Future Shopify modules must keep a business-level duplicate check
- Releasing a crashed run's ticket is safe only because each Shopify module also de-duplicates at the business
  level (point 5 above). A future Shopify webhook module must do the same; noted in `code-nodes/README.md`.

### I3 · Accepted risks (from the design)
- A crash bug hit by every run sends one Slack message per run (no grouping).
- A hard crash that also loses the database: the sweep releases the ticket later, but no per-crash log row.
- The 4 sub-workflows are not linked (a crashing sub fails its caller, whose link reports it).

## Verification run

- Unit tests (seen failing first): `tests/sub-workflows/*.test.js` 44/44; all module suites green.
- E2E: crash after the Guard (exec 672) released only its own ticket; the same delivery re-sent (exec 676) was
  processed, not dropped; the sweep released only the 25-minute-old test ticket (exec 666); a normal 4a cart
  (exec 680) was labelled with 4a's own run number.

## Remediation (approved by the user, 2026-12-10)

- **L1:** `04-sweep-release.sql` now has `WHERE source = 'shopify' AND status = 'processing' …`. Test
  `sweep (fix L1): a stuck ticket from another source is left alone` RED → GREEN.
- **L2:** `03-build-alert.js` escapes `&`, `<`, `>` in the workflow name, node name and error text. Tests
  `alert (fix L2): …` (2) RED → GREEN.
- Suite: `tests/sub-workflows/*.test.js` 47/47. SUB · Error Handler re-imported and re-published (active version
  e3213bd7…); the live nodes equal the code-nodes files.
- Not changed: I1 (policy choice), the same Slack escaping in SUB · Finish run (separate, optional).
