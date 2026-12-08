# SUB · Finish run + Module 2b switch-over: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared `SUB · Finish run` sub-workflow, fix the three unhandled Postgres failures in Module 2b, and switch 2b's endings over to "Ending node → one reply → Finish run".

**Architecture:**
- Each ending in a module produces one item with an `outcome` and its log fields.
- Webhook modules send it through a single Respond node (code and body taken from the item), then call `SUB · Finish run`.
- Inside, a Code node maps `outcome` to `execution_status` and an alert text, a Switch on `outcome` sends `error` (and unknown values) to a Slack alert first, and every path then logs through the existing `SUB · Log Automation Event`.

**Tech Stack:** n8n 2.49.8 (Code, Switch, Execute Workflow, Respond to Webhook, Postgres nodes), PostgreSQL 16 (`ecommerce`), node:test with `tests/module-7/harness.js` (runs Code-node files) and `tests/module-2/pg.js` (runs SQL files as `ecommerce_app` inside BEGIN…ROLLBACK).

**Spec:** `docs/superpowers/specs/2026-12-08-finish-run-subworkflow-design.md`

**Scope of this plan:** spec section 7, step 1 only (the sub-workflow plus 2b). Modules 6a, 1, 6b, 7 and 2a each get their own short plan afterwards, reusing Task 1's interface unchanged.

## Global Constraints

- `execution_status` values allowed by the table: `started / success / failed / skipped_duplicate / partial`. No new values.
- Outcome → status: success→success, skipped→skipped_duplicate, partial→partial, rejected→failed, error→failed. An unknown outcome is logged as failed and alerted.
- The alert goes **before** the log on the error branch. The alert text has no customer text and no query text: workflow name, the **first line** of `error_message` cut to **200** characters, and the execution id.
- Resend window: a duplicate whose row is still `received` and whose last attempt is older than **5 minutes** is processed again.
- No change to the SQL of `SUB · Log Automation Event` or to `SUB · Notify Slack`.
- Secrets only in n8n credentials or `.env`. The Slack channel stays `$env.SLACK_CHANNEL` (inside SUB · Notify Slack).
- Code-node logic lives in files under `code-nodes/`. The build scripts read those files directly.
- No runs that post real Slack messages or call Groq without the user's approval. The user publishes and commits. Importing unpublishes a workflow.
- Canvas: numbered stage sticky notes, no node groups.

## Review Focus

1. A multi-line `error_message` that includes SQL with customer text → the alert carries only the first line, ≤200 characters (Task 1 test).
2. `outcome` missing or misspelled → logged `failed` with "Unknown outcome", and alerted (Task 1 test).
3. The log write fails inside Finish run (database down) → the alert has already gone out, the result says `logged: false`, nothing throws (Task 1 test).
4. A resend while the first run is still working (row `received`, under 5 minutes), or a second resend just after a reprocess → still a duplicate, never answered twice (Task 3 tests).
5. The reply text (`body`) and the customer's message never reach `automation_logs` or the alert → Prepare passes on only whitelisted fields (Task 1 test).

---

### Task 1: SUB · Finish run, its Code nodes and tests

**Files:**
- Create: `code-nodes/sub-finish-run/01-prepare.js`, `code-nodes/sub-finish-run/02-log-entry.js`, `code-nodes/sub-finish-run/03-result.js`
- Test: `tests/sub-workflows/finish-run.test.js` (requires `../module-7/harness`)

**Interfaces:**
- Produces, as the **input contract every module sends** (one item):
  `{ outcome: 'success'|'skipped'|'partial'|'rejected'|'error', workflow_name, event_type, execution_reference, error_message: string|null, details: object, event_row_id: number|null, event_status: string|null }`.
  Webhook modules may add `status_code` and `body`. Finish run ignores them.
- `01-prepare.js` (node "Prepare") outputs `{ outcome, workflow_name, event_type, execution_reference, execution_status, error_message, details, event_row_id, event_status, alert: boolean, text: string|null }`. Only these keys pass on.
- `02-log-entry.js` (node "Log entry") outputs the Prepare item without `alert` and `text`. It reads `$('Prepare')`.
- `03-result.js` (node "Result") outputs `{ logged: boolean, alerted: boolean }`. Input = the Log call's output (`{log_id}` or `{error}`). `alerted` = `$('Alert on Slack').isExecuted && $('Alert on Slack').first().json.slack_ok === true`.

- [ ] **Step 1: Write the failing tests** in `tests/sub-workflows/finish-run.test.js`:
  - `prepare: each outcome maps to its status` covers success→success, skipped→skipped_duplicate, partial→partial, rejected→failed, error→failed. Only `error` has `alert: true`.
  - `prepare: error alert text` has input `error_message: 'Saving the support message failed: permission denied\nINSERT INTO support_conversations … Where is my order'`, `workflow_name: 'customer-support'`, `execution_reference: '700'`. Expect `text === 'ALERT customer-support failed: Saving the support message failed: permission denied (execution 700)'` and `!text.includes('Where is my order')`.
  - `prepare: alert text is cut to 200 characters of error` has a 300-character single line. Expect the error part to be exactly 200 characters.
  - `prepare: unknown outcome` has `outcome: 'sucess'` and `error_message: null`. Expect `execution_status: 'failed'`, `alert: true`, `error_message === 'Unknown outcome "sucess"'`.
  - `prepare: missing outcome` has no `outcome`. Expect `error_message === 'Unknown outcome "undefined"'`, alert.
  - `prepare: unknown outcome keeps the original error` has `outcome: 'x'` and `error_message: 'boom'`. Expect `'Unknown outcome "x": boom'`.
  - `prepare: only whitelisted keys pass on` has input with `status_code: 200, body: { reply: 'Your order…' }`. Expect the output keys to be exactly the Prepare list above, and `JSON.stringify(out)` not to include `Your order`.
  - `prepare: defaults` has `details` undefined → `{}`, and `event_row_id`/`event_status` undefined → `null`.
  - `log entry: drops alert and text` stubs `Prepare`. Expect no `alert`/`text` keys, and `execution_status` kept.
  - `result: logged and alerted` has input `{ log_id: 9 }` and stub `Alert on Slack` executed with `slack_ok: true` → `{ logged: true, alerted: true }`.
  - `result: log failed, no alert branch` has input `{ error: 'connect ECONNREFUSED' }` and stub `Alert on Slack` with `isExecuted: false` → `{ logged: false, alerted: false }`.

- [ ] **Step 2: Run them.** `node --test tests/sub-workflows/finish-run.test.js`. Expected: FAIL (the files don't exist).
- [ ] **Step 3: Implement the three files** to the interfaces above. Each file starts with a header comment saying which node it is and its input and output, like the existing code-node files.
- [ ] **Step 4: Run them.** Same command. Expected: all pass.
- [ ] **Step 5: Ledger line.** No commit: the user commits.

### Task 2: Build and import SUB · Finish run

**Files:**
- Create (scratchpad): `build_finish_run.py`, which reads `code-nodes/sub-finish-run/*.js`
- Create: `workflows/sub-workflows/sub-finish-run.json` (the export)
- Modify: `code-nodes/README.md` (new section), `workflows/README.md` (new row)

**Interfaces:**
- Consumes: Task 1's files.
- Produces: workflow id **`subFinishRun0001`**, name **`SUB · Finish run`**. Modules call it with Execute Workflow 1.4, `waitForSubWorkflow: true`, inputs passthrough (the same `SUB_INPUTS` as `build_m2b.py`).

Nodes, left to right:
1. `When Executed by Another Workflow` (executeWorkflowTrigger 1.3, `inputSource: passthrough`)
2. `Prepare` (Code 01)
3. `Kind of ending` (Switch). Rules on `{{ $json.outcome }}` equal to `success`, `skipped`, `partial`, `rejected`, `error`, with outputs renamed to those words, and fallback output **extra**, renamed `unknown`.
4. `Alert on Slack` (Execute Workflow → `P6XQfciNsSq2ISqv` SUB · Notify Slack, wait true). It's fed by the `error` and `unknown` outputs. Its `text` comes from Prepare.
5. `Log entry` (Code 02). It's fed by success/skipped/partial/rejected and by `Alert on Slack`.
6. `Log` (Execute Workflow → `MSAn7N1X66i3Jk9K`, wait true, **onError `continueRegularOutput`**)
7. `Result` (Code 03)

Plus one gray sticky note: "### SUB · Finish run: paperwork at the end of every run. Errors alert Slack first, then everything is logged."

- [ ] **Step 1: Build.** `python build_finish_run.py <root> <out>`. Expected: "wrote …: 8 nodes".
- [ ] **Step 2: Import.** Use the same three commands as for 2b (docker cp, `n8n import:workflow`, then `rm` as root).
- [ ] **Step 3: Verify.** Compare the `n8n` database's `workflow_entity.nodes` for `subFinishRun0001` with the build. Expected: 0 parameter differences, and 4 connections into `Log entry`.
- [ ] **Step 4: The user publishes `SUB · Finish run`.** All existing subs are published (checked: `active = t`).
- [ ] **Step 5: Export.** Export to `workflows/sub-workflows/sub-finish-run.json`, check it holds no secrets, and update both READMEs.

### Task 3: Save message: let a stuck message be processed again

**Files:**
- Modify: `code-nodes/module-2b-ai-customer-support/02-save-message.sql`
- Test: `tests/module-2/save.test.js`

**Interfaces:**
- Produces: the same 4 return columns (`conversation_id, is_new, previous_reply, previous_status`). `is_new` is now also true when the conflict row is stale.

Rule:
- The conflict row is **stale** when `conversation_status = 'received'` and `COALESCE((context->>'reprocessed_at')::timestamptz, created_at) < now() - interval '5 minutes'`.
- On conflict, `DO UPDATE` sets `context = context || {"reprocessed_at": now()}` **only when stale** (otherwise it writes the same value back, as today).
- `is_new = (xmax = 0) OR (context->>'reprocessed_at')::timestamptz = now()`.
- When stale, `previous_reply` and `previous_status` are NULL.

- [ ] **Step 1: Write the failing tests** (setup rows use `created_at = now() - interval '10 minutes'` and so on):
  - `save: a stuck received message older than 5 minutes is processed again`: expect `is_new === true`, previous columns null, still 1 row, and `context->>'reprocessed_at'` set (checked with `after`).
  - `save: a received message under 5 minutes old is still a duplicate`: `created_at = now() - interval '2 minutes'` → `is_new === false`.
  - `save: just reprocessed (reprocessed_at 1 minute ago, created 20 minutes ago) is a duplicate`: `is_new === false`.
  - `save: an old answered message is still a duplicate with its reply`: status `answered`, 1 hour old → `is_new === false`, and `previous_reply` returned.
- [ ] **Step 2: Run them.** `node --test tests/module-2/save.test.js`. Expected: the first new test fails, and the others pass or fail for the right reason.
- [ ] **Step 3: Implement the rule** in the SQL, with a comment block explaining it. Keep the existing warning about the dollar sign followed by a number.
- [ ] **Step 4: Run** `node --test "tests/module-2/*.test.js"`. Expected: all pass.

### Task 4: 2b ending nodes (replacing the log entries)

**Files:**
- Rename the folder `code-nodes/module-2b-ai-customer-support/log-entries/` → `endings/`. The files are `invalid.js`, `duplicate.js`, `db-failure.js` (Save failed), **new** `context-failure.js`, `answered.js`, `escalated.js`.
- Test: `tests/module-2/logs-2b.test.js` → rename to `tests/module-2/endings-2b.test.js`. Update `tests/module-2/sql-comments.test.js` and any other test whose path changes.

**Interfaces:**
- Consumes: Task 1's input contract.
- Each ending outputs the contract plus `status_code` and `body`. They **don't** output `execution_status`.

| File | outcome | status_code | body | error_message |
|---|---|---|---|---|
| invalid | rejected | 400 | `{status:'invalid', errors}` | as today |
| duplicate | skipped | 200 | `{status:'duplicate', conversation_status, reply}` (today's Respond body; the default reply text is unchanged) | null |
| db-failure | error | 500 | `{status:'error', reason:'Message could not be saved, please try again'}` | as today |
| context-failure | error | 500 | `{status:'error', reason:"Sorry, we couldn't process your message right now. Please try again in a few minutes."}` | `'Reading the customer context failed: ' + reason` |
| answered | success, or **error if the input has `error`** | 200 | `{status:'answered', reply: Check reply.reply}`, sent in both cases | null, or `'Answer sent but not saved: ' + reason` |
| escalated | error if the update failed, else partial if Slack failed, else success | null | null | `'Escalation not saved: ' + reason` (plus `'; Slack alert failed: …'` if both failed) / today's partial text / null |

- `details` stay exactly as today's tests assert (including `details.outcome: 'answered'/'escalated'`).
- The error-reason helper is the same as `db-failure.js` today (`{message}`, `{error:"…"}`, `{error:{message, description}}`, `{}` → `'unknown error'`), copied into each file that needs it.
- `escalated.js` reads whether the update failed from `$('Respond 200 (a person will reply)').first().json.error` (that Respond node passes on whichever Update output reached it), and Slack from `$input`.
- `context-failure.js` reads the error from `$input` and the message id from `Validate message`.

- [ ] **Step 1: Write the failing tests.** Update every existing assertion from `execution_status: X` to the matching `outcome`. Add:
  - `context-failure: error, 500, polite text, reason in any error shape`, using the same 4 error shapes as the db-failure test.
  - `answered: update failed → outcome error, reply still sent in body`.
  - `escalated: update failed → error even when Slack worked`.
  - `escalated: update and Slack both failed → error message names both`.
  - `every ending: no customer email or message text in error_message/details`, which keeps today's `common()` check.
  - `every ending except escalated: status_code and body set`.
- [ ] **Step 2: Run.** `node --test tests/module-2/endings-2b.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** the file changes and the rename.
- [ ] **Step 4: Run** `node --test "tests/module-2/*.test.js"`. Expected: all pass, with no stale `log-entries` path left (`grep -rn "log-entries" tests code-nodes/module-2b-ai-customer-support` → nothing).

### Task 5: Rewire 2b and import

**Files:**
- Modify (scratchpad): `build_m2b.py`
- Modify: `workflows/modules/module-2b-ai-customer-support.json` (export), `code-nodes/README.md` (2b section: endings table)

**Interfaces:**
- Consumes: Task 2 (`subFinishRun0001`), Task 3 (SQL), Task 4 (endings).
- Produces the 2b node names used by the editor test file (Task 6):

| Remove | Add |
|---|---|
| Respond 400 (invalid), Respond 500 (not saved), Respond 200 (already received), Respond 200 (answer) | **`Reply`**: one Respond to Webhook. `responseBody = {{ $json.body }}`, `options.responseCode = {{ $json.status_code }}`. The node's source shows `responseCode` as a plain number field with no expression block, so it accepts an expression. Confirm it in the import check. |
| all `Log entry: *` and `Log: *` nodes | `Ending: invalid`, `Ending: save failed`, `Ending: duplicate`, `Ending: context failed`, `Ending: answered`, `Ending: escalated` (Code, from Task 4), and **one** `Finish run` (Execute Workflow → `subFinishRun0001`, wait true) |

Wiring:
- `Message valid?` false → `Ending: invalid` → `Reply`
- `Save message` error output → `Ending: save failed` → `Reply`
- `Message is new?` false → `Ending: duplicate` → `Reply`
- `Get customer context` gets `onError: continueErrorOutput`. Its error output → `Ending: context failed` → `Reply`
- `Update conversation (answered)` gets `onError: continueErrorOutput`. **Both** outputs → `Ending: answered` → `Reply`
- `Update conversation (escalated)` gets `onError: continueErrorOutput`. **Both** outputs → `Respond 200 (a person will reply)` → `Slack text` → `Slack: needs a person` → `Ending: escalated`
- `Reply` → `Finish run`, and `Ending: escalated` → `Finish run`

Keep the stage zones. Add the new nodes to the right zone and update the zone texts (① "…errors → 500 + Slack alert", and the escalation lane text loses "→ log (partial…)" in favour of "→ Finish run").

- [ ] **Step 1: Build.** Expected: "wrote …: N nodes". The count is 44 − 14 removed (4 Respond + 5 Log entry + 5 Log) + 8 added (Reply + 6 Endings + Finish run) = **38**. Fix the build if it differs.
- [ ] **Step 2: Import and verify** as in Task 2, step 3 (0 differences). Also check that `Reply`'s stored `responseCode` is the expression string.
- [ ] **Step 3: The user republishes Module 2b.**
- [ ] **Step 4: Export** the workflow and update `code-nodes/README.md`.

### Task 6: Real-run check, editor tests, records

**Files:**
- Modify: `manual test cases/MODULE-2B-EDITOR-TESTS.md` (regenerate with the scratchpad generators: change `gen_m2b_editor_tests.js` to the endings files plus `sub-finish-run/01-prepare.js`)
- Modify: `tests/test-results.md`, the ledger

- [ ] **Step 1: Run the full suites:** `node --test "tests/module-2/*.test.js" tests/sub-workflows/finish-run.test.js`. Expected: all pass. Record the counts.
- [ ] **Step 2: Real run, with the user's approval first (one Groq call, no Slack).** `send_support.py "Where is my order #1005?"` → expect 200 answered. Check that `automation_logs` has a new `success` row for that execution, and that a `SUB · Finish run` execution exists with `Result.logged = true`.
- [ ] **Step 3: Editor test file.** Change T3/T4 to the new node names. Change T5 (revoke INSERT) to expect the 500 and **a real Slack alert**, marked as sending Slack (or pin `Alert on Slack`). Add **T10 "context read fails"**: in the editor, temporarily change `Get customer context`'s query to `SELECT 1/0`, run, then undo without saving. (Revoking SELECT won't work: it would also break `Save message`, whose RETURNING needs SELECT.) Expect a 500 with the polite text, the message row stuck `received`, and a resend within 5 minutes treated as a duplicate. Update T6–T9 for the endings. Regenerate the expected results by running the real files, and check that every JSON block parses.
- [ ] **Step 4: Record the run** in `tests/test-results.md`, add the ledger lines, and update the spec status. Hand it to the user to commit.

---

## Later plans (not part of this one)
Each one reuses Task 1's input contract. 6a and 1 also keep their guard fields (`event_row_id`, `event_status`) and their 401 `rejected` ending. 6b, 7 and 2a have no `Reply` node.
