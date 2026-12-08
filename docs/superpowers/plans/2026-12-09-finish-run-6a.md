# SUB · Finish run → Module 6a switch-over: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Switch Module 6a's 6 endings to "Ending node → (shared Reply) → SUB · Finish run", so a database failure also alerts Slack.

**Architecture:** the same pattern as 2b (`docs/superpowers/plans/2026-12-08-finish-run-2b.md`, Task 1's input contract, unchanged). The happy path keeps its own `Respond 200 Accepted`, because Shopify is answered before the stock alert, just as 2b's escalation lane works. Its ending runs after Slack and goes straight to Finish run.

**Tech Stack:** n8n 2.49.8, node:test plus `tests/module-7/harness.js`, `tests/send_webhook.py` (signed test deliveries).

**Spec:** `docs/superpowers/specs/2026-12-08-finish-run-subworkflow-design.md` (section 7, step 2)

## Global Constraints
- Same as the 2b plan: outcome → status mapping, alert before log, no new statuses, no secrets, the user publishes and commits, ask before anything posts to Slack.
- **The guard fields stay exactly as today** (`event_row_id`, `event_status`), so SUB · Log Automation Event still marks the delivery `completed` or `failed` in `processed_events`. This matters: a `failed` delivery lets Shopify's retry through.
- 6a has no build script: patch the **live** workflow (export it first, and check the export equals what n8n stores) with a scratchpad script, never by retyping nodes.

## Review Focus
1. A database failure must still mark the delivery `failed`, so Shopify's retry is processed (`event_status: 'failed'` kept, Task 1 test).
2. A Slack failure on the happy path → `partial`, delivery still `completed`, no error alert (Task 1 test).
3. Duplicate and rejected endings must **not** touch `processed_events` (`event_row_id: null`, Task 1 tests).
4. The Save error item can arrive as `{message, error:{description}}` or `{error:"…"}` → the reason is still readable (Task 1 test).
5. The reply bodies Shopify receives are unchanged, word for word (Task 1 tests compare them with today's Respond bodies).

---

### Task 1: 6a ending nodes and tests
**Files:**
- Rename the folder `code-nodes/module-6a-inventory-update/log-entries/` → `endings/` (same 6 file names)
- Create the test file `tests/module-6a/endings.test.js` (6a has no unit tests yet)

| File | Ending node | outcome | Reply | Reply body (today's, unchanged) | event_status |
|---|---|---|---|---|---|
| duplicate-webhook | Ending: duplicate webhook | skipped | 200 | `{status:'duplicate', reason}` | null (row null) |
| rejected | Ending: rejected | rejected | 401 | `{status:'rejected', reason}` | null (row null) |
| invalid-payload | Ending: invalid payload | rejected | 400 | `{status:'invalid_payload', errors}` | failed |
| unknown-product | Ending: unknown product | rejected | 200 | `{status:'unknown_product', inventory_item_id}` | completed |
| db-failure | Ending: DB failure | **error** (alert) | 500 | `{status:'error', reason:'Stock level could not be stored; please retry'}` | failed |
| processed | Ending: processed | success / partial | none (own Respond) | none | completed |

- Every ending keeps today's `workflow_name`, `event_type`, `error_message` and `details`, drops `execution_status`, and adds `outcome`, `status_code` and `body`.
- db-failure reads the error from `$input` (it now runs directly on Save's error output) with the 2b reason helper. The text stays `'Database update failed: ' + reason`.

- [ ] **Step 1:** write the tests (one per row, plus processed with Slack ok / Slack failed / no alert, and db-failure in 3 error shapes). Run `node --test tests/module-6a/endings.test.js` → FAIL.
- [ ] **Step 2:** change the 6 files. Run again → all pass. Also run `node --test "tests/module-2/*.test.js" tests/sub-workflows/finish-run.test.js tests/module-6a/*.test.js` → all pass.

### Task 2: Patch, import, publish
**Files:** scratchpad `patch_6a.py`. It reads the fresh export and writes the patched workflow.
- **Remove (17):** 5 Respond nodes (duplicate, 401, 400, unknown product, 500), 6 `Log entry: *`, 6 `Log: *`.
- **Add (8):** the 6 `Ending: *` Code nodes (from Task 1's files), `Reply` (Respond to Webhook 1.5, body `{{ $json.body }}`, code `{{ $json.status_code }}`) and `Finish run` (Execute Workflow → `subFinishRun0001`, wait true).
- **Wiring:**
  - Route by verdict: duplicate → Ending: duplicate webhook, rejected → Ending: rejected.
  - Payload valid? false → Ending: invalid payload.
  - Save stock level error output → Ending: DB failure.
  - Product found? false → Ending: unknown product.
  - Those 5 endings → Reply → Finish run.
  - Alert needed? false **and** Slack: inventory alert → Ending: processed → Finish run.
- Keep every other node exactly as it is. Re-fit the sticky notes to their nodes, with no overlaps.
- Expected node count: 33 − 17 + 8 = **24**.

- [ ] **Step 1:** export 6a and compare it with the database (expect equal). Then patch and check: 24 nodes, all links valid, no overlapping notes.
- [ ] **Step 2:** import and verify (0 differences, `Reply` code stored as an expression). **The user republishes 6a.**
- [ ] **Step 3:** export to `workflows/modules/module-6a-inventory-update.json`, and update `code-nodes/README.md` (6a section) and `workflows/README.md` if needed.

### Task 3: Real-run check, editor test file, records
- [ ] **Step 1 (ask first, no Slack):** send one signed **duplicate-free, no-status-change** delivery with `tests/send_webhook.py`, for example the same quantity as now, so no stock alert fires. Expect 200 accepted, a `success` row in automation_logs, `processed_events` → completed, and Finish run with `logged: true`.
- [ ] **Step 2:** write `manual test cases/MODULE-6A-EDITOR-TESTS.md` (6a has none yet), about 8 tests covering every ending: processed (no alert), processed with an alert (real Slack), Slack failed → partial (pinned), duplicate, rejected (bad signature), invalid payload, unknown product, and DB failure (500 + real Slack alert). Include pinned JSON from the generator, expected results computed with the real ending and prepare files, DBeaver steps, the "can't be tested" table and the results table.
- [ ] **Step 3:** append to `tests/test-results.md`, add ledger lines, and hand over for the user to commit.
