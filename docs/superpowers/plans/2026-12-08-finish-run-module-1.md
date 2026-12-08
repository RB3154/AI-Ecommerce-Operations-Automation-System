# SUB · Finish run → Module 1 switch-over: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Switch Module 1's 6 endings to "Ending node → (shared Reply) → SUB · Finish run", so a database failure also alerts Slack. This is the same job as Module 6a.

**Architecture:** a copy of the 6a pattern (`docs/superpowers/plans/2026-12-09-finish-run-6a.md`), with the same input contract. The happy path keeps its own `Respond 200 Accepted`, because Shopify is answered before the email, AI note and Slack. Its ending runs after Slack and goes straight to Finish run.

**Tech Stack:** n8n 2.49.8, node:test plus `tests/module-7/harness.js`, `tests/send_webhook.py`.

**Spec:** `docs/superpowers/specs/2026-12-08-finish-run-subworkflow-design.md` (section 7, step 3)

## Global Constraints
- Same as the 6a plan: outcome → status mapping, alert before log, the guard fields (`event_row_id`, `event_status`) exactly as today, no secrets, the user publishes and commits, ask before anything sends email or posts to Slack.
- Patch the **live** export with a scratchpad script (export it first and check it equals what n8n stores). The email, AI note, Groq and Slack nodes are kept exactly as they are; only their positions change.

## Review Focus
1. A database failure still marks the delivery `failed`, so Shopify's retry is processed.
2. A failed email or failed Slack → `partial`, with the delivery still `completed`, so a retry can't send a second confirmation email. No error alert.
3. Duplicate webhook and rejected endings don't touch `processed_events`. A duplicate order marks its delivery `completed`.
4. The reply bodies Shopify gets are unchanged, word for word.

---

### Task 1: Module 1 ending nodes and tests
**Files:**
- Rename `code-nodes/module-1-order-management/log-entries/` → `endings/` (same 6 file names)
- Create `tests/module-1/endings.test.js` (Module 1 has no unit tests yet)

| File | Ending node | outcome | Reply | Reply body (today's, unchanged) | Delivery marked |
|---|---|---|---|---|---|
| duplicate-webhook | Ending: duplicate webhook | skipped | 200 | `{status:'duplicate', reason}` | unchanged |
| rejected | Ending: rejected | rejected | 401 | `{status:'rejected', reason}` | not recorded |
| invalid-payload | Ending: invalid payload | rejected | 400 | `{status:'invalid_payload', errors}` | failed |
| duplicate-order | Ending: duplicate order | skipped | 200 | `{status:'duplicate_order', order_number}` | completed |
| db-failure | Ending: DB failure | **error** (alert) | 500 | `{status:'error', reason:'Order could not be stored; please retry'}` | failed |
| processed | Ending: processed | success / partial (email or Slack failed) | none (own Respond) | none | completed |

- Each ending keeps today's log fields, drops `execution_status`, and adds `outcome`, `status_code` and `body`.
- db-failure reads the error from `$input` using the shared reason helper. Its text stays `'Database insert failed: ' + reason`.

- [ ] **Step 1:** write the tests:
  - one test per row;
  - processed in 4 cases: all fine, email failed, Slack failed, both failed;
  - db-failure with 4 error shapes.

  Run `node --test tests/module-1/endings.test.js` → expect FAIL.
- [ ] **Step 2:** change the 6 files. Run that file again, then run the full suite with module-1 added → expect all to pass.

### Task 2: Patch, import, publish
- **Remove (17 nodes):**
  - 5 Respond nodes: duplicate, 401, 400, order already stored, 500;
  - 6 `Log entry: *` nodes;
  - 6 `Log: *` nodes.
- **Add (8 nodes):**
  - 6 `Ending: *` nodes;
  - `Reply` (code `{{ $json.status_code }}`, body `{{ $json.body }}`);
  - `Finish run` (calls `subFinishRun0001`, waits for it).
- **Wiring:**
  - Route by verdict: duplicate → Ending: duplicate webhook; rejected → Ending: rejected.
  - Payload valid? false → Ending: invalid payload.
  - Save error output → Ending: DB failure.
  - New order? false → Ending: duplicate order.
  - Those 5 endings → Reply → Finish run.
  - Slack: new order → Ending: processed → Finish run.
- **Layout:** the same grid as 6a.
  - The main path is in one row, with the email and AI branch in a row above it.
  - The early endings sit in a row under the node each comes from.
  - Reply and Finish run sit at the bottom right.
  - One sticky note per stage, with no overlaps.
- **Expected node count:** 35 − 17 + 8 = **26** working nodes, plus the sticky notes.

- [ ] **Step 1:** export and compare with the database. Patch, then check: node count, links, notes, and that the kept nodes are unchanged.
- [ ] **Step 2:** import and verify (0 differences). **The user republishes Module 1.**
- [ ] **Step 3:** export to the repo, and update both READMEs.

### Task 3: Real-run check, editor test file, records
- [ ] **Step 1 (ask first):** send one signed **duplicate order**: an order that's already stored, sent with a new delivery id. This sends no email, no Slack and no AI call. Expect:
  - `200 {"status":"duplicate_order",…}`;
  - a `skipped_duplicate` row in automation_logs;
  - the delivery marked `completed`;
  - Finish run returns `logged: true`.
- [ ] **Step 2:** write `manual test cases/MODULE-1-EDITOR-TESTS.md` with about 8 tests:
  1. new order: email in Mailpit, Slack and Groq;
  2. email fails → partial (pinned);
  3. duplicate webhook;
  4. duplicate order;
  5. rejected;
  6. invalid payload;
  7. DB failure (500 + Slack alert) followed by the retry;
  8. AI note fallback (AI node pinned to fail).

  Compute expected results from the real files with a generator script.
- [ ] **Step 3:** update test-results and the ledger, then hand over for the user to commit.
