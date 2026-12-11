# Phase 5 · Central Error Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One workflow, **SUB · Error Handler**, that records + alerts every unexpected crash of the 11 module workflows and releases stuck Shopify tickets (instantly per crashed run, and by a 20-minute sweep).

**Architecture:** Each Shopify ticket in `processed_events` gets the claiming run's number (`execution_reference`), passed by the 3 callers to the Guard. SUB · Error Handler has two triggers: an **Error Trigger** (describe → record + release by run number → Slack) and a **Schedule every 20 minutes** (release tickets stuck > 20 min → log + Slack only if any). The 11 modules link to it in Settings → Error workflow.

**Tech Stack:** n8n 2.49 (Error Trigger, Schedule Trigger, Code, Postgres, Execute Workflow), PostgreSQL 16 (`ecommerce`), node:test.

**Spec:** `docs/superpowers/specs/2026-12-10-phase-5-central-error-workflow-design.md`

## Global Constraints

- Code-node files live in `code-nodes/<workflow>/NN-name.ext` and are pasted verbatim into the workflow; the export in `workflows/` must match them (checked by script, as in Module 4).
- Never put `{{ }}` or `$N` placeholders in SQL comments (n8n evaluates them).
- SQL runs as `ecommerce_app`; tests use `tests/module-3/pg-top.js queryFileTop` (BEGIN … ROLLBACK). Code nodes are tested with `tests/module-7/harness.js runCodeNode`.
- Error text in logs and Slack: emails masked like Module 4 L1 (`a***@domain`), at most **300** characters.
- Sweep: Schedule **every 20 minutes**, release `status = 'processing'` with `last_received_at < now() - interval '20 minutes'`.
- Log names (n8n workflow id → `workflow_name`): `BXXFRoAGW2ISqNjw` order-management · `m2aKnowledgeBas1` knowledge-base · `m2bSupportFlow01` customer-support · `m3aReturnsFlow01` return-requests · `m3bRefundDecide1` refund-decision · `m4aCartReceived1` cart-received · `m4bCartRecover01` cart-recovery · `m5RecommendFlw01` product-recommendations · `7utvIInyxWOTKjfS` inventory-update · `8Fo5Dhrh85jF2IyT` daily-inventory-report · `m7BizReportFlow1` business-report. Unknown id → the n8n workflow name.
- New workflow id: **`subErrorHandler1`**, name **SUB · Error Handler**, log name `error-handler`, timezone Asia/Kolkata.
- **Approval points (ask the user first):** running the migration; importing / re-importing workflows; the crash test (it sends Slack and creates a throwaway workflow); deleting the throwaway workflow. Publishing/unpublishing is pre-approved (memory). Re-imports unpublish: restore each workflow's published state afterwards.

## Review Focus

1. **A ticket belonging to a still-running run must never be released by the Error Trigger path** — release only `WHERE execution_reference = <crashed id> AND status = 'processing'`. Test in Task 3.
2. **Error Trigger data without `execution`** (a failure inside a trigger node: n8n sends `{ trigger: {...}, workflow }`) — still produces a log row and alert ("the trigger failed"), never throws. Test in Task 2.
3. **The log write fails (database down)** — the Slack alert still goes out and says the log could not be written. Test in Task 2 (`buildAlert` with `logFailed`).
4. **Error message containing an email or a whole SQL query** — masked and cut to 300 characters. Test in Task 2.
5. **A Shopify retry of a released ticket** — the Guard turns `failed` back to `processing`, stores the **new** run's number and says `process`. Test in Task 4.

---

### Task 1: Database: `processed_events.execution_reference`

**Files:**
- Create: `database/migrations/2026-12-10-phase-5-error-handler.sql`
- Modify: `database/schema.sql` (processed_events table + index)
- Test: `tests/sub-workflows/error-handler-schema.test.js`

**Interfaces:**
- Produces: column `processed_events.execution_reference TEXT NULL`; index `processed_events_processing_exec_idx ON processed_events (execution_reference) WHERE status = 'processing'`.

- [ ] **Step 1: Write the failing test** `column and index exist`: query `information_schema.columns` for `processed_events.execution_reference` (data_type `text`, is_nullable `YES`) and `pg_indexes` for `processed_events_processing_exec_idx` whose indexdef contains `WHERE (status = 'processing'::text)`.
- [ ] **Step 2: Run** `node --test tests/sub-workflows/error-handler-schema.test.js` → FAIL (column missing).
- [ ] **Step 3: Write the migration** (idempotent: `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, in a transaction) and the same lines in `schema.sql`.
- [ ] **Step 4: Ask the user**, then run the migration as `db_admin`: `docker compose exec -T postgres psql -U db_admin -d ecommerce -f /database/migrations/2026-12-10-phase-5-error-handler.sql`. Rerun the test → PASS.

### Task 2: Error Handler · Path A code (describe + alert text)

**Files:**
- Create: `code-nodes/sub-error-handler/01-describe-crash.js` (Code, Run Once for All Items)
- Create: `code-nodes/sub-error-handler/03-build-alert.js` (Code, Run Once for All Items)
- Test: `tests/sub-workflows/error-handler.test.js`

**Interfaces:**
- Consumes: Error Trigger item `{ execution?: { id, url, error: { message, stack }, lastNodeExecuted, mode, retryOf? }, trigger?: { error: { message } }, workflow: { id, name } }`.
- Produces (01): one item `{ workflow_name, n8n_workflow_id, n8n_workflow_name, execution_reference /* string or null */, failed_node /* string or null */, error_message /* masked, ≤300 */, is_trigger_failure: boolean, is_simulated: $env.APP_MODE !== 'live' }`.
- Produces (03): input = 01's fields joined with the record step's result `{ log_id, events_released }` or `{ error }` (record step On Error: continue); output `{ text }` for SUB · Notify Slack.

- [ ] **Step 1: Write the failing tests** (harness `runCodeNode`):
  - `maps a known workflow id to its log name`: workflow `{id:'m4aCartReceived1', name:'Module 4a · Cart received'}`, execution `{id:'812', lastNodeExecuted:'Save cart', error:{message:'boom'}}` → `workflow_name === 'cart-received'`, `execution_reference === '812'`, `failed_node === 'Save cart'`, `is_trigger_failure === false`.
  - `unknown workflow falls back to its n8n name`: id `zzz` name `Scratch` → `workflow_name === 'Scratch'`.
  - `trigger failure has no execution`: `{ trigger:{ error:{ message:'Webhook could not start' } }, workflow:{id:'BXXFRoAGW2ISqNjw', name:'…'} }` → `execution_reference === null`, `failed_node === null`, `is_trigger_failure === true`, `error_message === 'Webhook could not start'`.
  - `masks emails and caps at 300`: message `'duplicate key for tara.bose@example.org ' + 'x'.repeat(400)` → contains `t***@example.org`, not `tara.bose`, `length <= 300`.
  - `missing message`: execution without error.message → `error_message === 'Unknown error'`.
  - alert `released`: `{workflow_name:'cart-received', failed_node:'Save cart', error_message:'boom', execution_reference:'812', events_released:1}` → text === `⚠️ cart-received crashed at "Save cart": boom (execution 812). The Shopify delivery was released, so Shopify's retry will be processed.`
  - alert `nothing released`: same with `events_released:0` → text ends `(execution 812).`
  - alert `log failed`: input has `error` and no `log_id` → text ends `(execution 812). Could not write the log row.`
  - alert `trigger failure`: `is_trigger_failure:true` → text === `⚠️ <name>: the trigger failed: <message>.`
- [ ] **Step 2: Run** `node --test tests/sub-workflows/error-handler.test.js` → FAIL (files missing).
- [ ] **Step 3: Implement** both files. Reuse the Module 4 masking regex from `code-nodes/module-4b-recovery-check/endings/run-done.js` (copy it; Code nodes can't share files). Mask first, then cut to 300.
- [ ] **Step 4: Run** → PASS.

### Task 3: Error Handler · SQL (record + release, sweep)

**Files:**
- Create: `code-nodes/sub-error-handler/02-record-and-release.sql`
- Create: `code-nodes/sub-error-handler/04-sweep-release.sql`
- Create: `code-nodes/sub-error-handler/05-sweep-alert.js` (Code: builds the sweep's log fields + Slack text)
- Test: `tests/sub-workflows/error-handler-sql.test.js`, add sweep-alert cases to `tests/sub-workflows/error-handler.test.js`

**Interfaces:**
- 02 params `[ workflow_name, execution_reference, failed_node, error_message, details_json ]` → one row `{ log_id, events_released }`. Inserts `automation_logs` (`event_type 'workflow/crashed'`, status `failed`, details = `$5` jsonb). Updates `processed_events` set `status='failed'`, `error_message = 'run ' || $2 || ' crashed at ' || coalesce($3,'the trigger')` where `execution_reference = $2 AND status = 'processing'` (no-op when `$2` is null).
- 04 no params → one row `{ released, event_types /* text[] */ }` (0 and `{}` when nothing). Updates rows `status='processing' AND last_received_at < now() - interval '20 minutes'` to `failed`, `error_message = 'released by sweep: stuck in processing over 20 minutes'`.
- 05 input 04's row → `{ skip: true }` when `released = 0`; else `{ skip:false, workflow_name:'error-handler', event_type:'processed_events/sweep', execution_status:'failed', error_message:'Released <n> Shopify deliveries stuck in processing over 20 minutes (<types>)', details:{released, event_types, is_simulated}, text:'⚠️ Sweep: released <n> stuck Shopify deliveries (<types>), so Shopify\'s retry will be processed.' }`.

- [ ] **Step 1: Write the failing tests** (`queryFileTop`, setup inserts test rows with event ids `test-p5-…`):
  - `releases only the crashed run's ticket`: two `processing` rows, exec refs `'9001'` and `'9002'`; call with `'9001'` → `events_released = 1`; `after` query shows 9001 `failed` with error `run 9001 crashed at Save cart`, 9002 still `processing`. (Review Focus 1)
  - `does not touch a completed ticket`: row `completed` with ref `'9003'`; call with `'9003'` → `events_released = 0`, still `completed`.
  - `writes one failed log row`: returned `log_id` row has `workflow_name 'cart-received'`, `event_type 'workflow/crashed'`, `execution_status 'failed'`, details node = `'Save cart'`.
  - `null execution reference releases nothing`: `$2 = null` → `events_released = 0`, log row still written.
  - sweep `releases only old processing rows`: rows `processing` 25 min old, `processing` 5 min old, `completed` 25 min old (set `last_received_at` in setup) → `released = 1`, only the 25-min processing row is `failed`.
  - sweep `nothing stuck` → `released = 0`, `event_types = '{}'`. (Run inside the rollback after setting every existing `processing` row's `last_received_at` to now(), so real data can't interfere.)
  - 05 cases: `released 0 → skip true`; `released 2, ['orders/create','checkouts/create']` → exact `error_message` and `text` above.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the two SQL files (single top-level statement, data-changing CTEs like `sub-log-automation-event/01-write-log-and-close-event.sql`) and 05.
- [ ] **Step 4: Run** → PASS, and run `tests/module-3/sql-comments.test.js`-style check (no `{{`/`$N` in comments) over the new SQL.

### Task 4: Guard + callers pass the run number

**Files:**
- Create: `code-nodes/sub-shopify-webhook-guard/00-caller-add-run-number.js` (pasted into a new Code node "Add run number" in Modules 1, 4a, 6a, between Webhook and Guard)
- Modify: `code-nodes/sub-shopify-webhook-guard/01-verify-shopify-signature.js` (output also `caller_execution_id: item.json.caller_execution_id ?? null`)
- Modify: `code-nodes/sub-shopify-webhook-guard/02-claim-webhook-id.sql` (4th param; INSERT sets `execution_reference = $4`; ON CONFLICT sets it only when the prior status was `failed`)
- Test: `tests/sub-workflows/guard-run-number.test.js`

**Interfaces:**
- Produces: Guard claim params `[ $json.topic, $json.webhook_id, $json.signature_ok, $json.caller_execution_id ]`.
- "Add run number" output: every input item unchanged **including `binary`** (the Guard needs the raw body) plus `json.caller_execution_id = $execution.id`.

- [ ] **Step 1: Write the failing tests:**
  - `Add run number keeps binary and adds the id` (harness with `$execution.id = '777'` and an item with `binary.data`) → output binary identical, `caller_execution_id === '777'`.
  - `verify passes caller_execution_id through`.
  - claim `new ticket stores the run number`: new event id, `$4 = '777'` → row `execution_reference '777'`, `processing`.
  - claim `retry of a failed ticket stores the new run number` (Review Focus 5): setup row `failed`, ref `'700'`; call with `'778'` → `prior_status 'failed'`, row `processing`, ref `'778'`.
  - claim `duplicate keeps the original run number`: setup `completed` ref `'700'`; call `'779'` → ref still `'700'`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS; rerun all existing suites that cover the Guard and the 3 callers (`tests/module-1`, `tests/module-4`, `tests/module-6a`) → still pass.

### Task 5: Build, import, link, publish

**Files:**
- Create: `workflows/sub-workflows/sub-error-handler.json` (built by a scratchpad builder script from the code-nodes files, like `build_m4.py`)
- Modify: the 11 module exports (`settings.errorWorkflow = 'subErrorHandler1'`) and the Guard export + the 3 callers (new node "Add run number", wiring Webhook → Add run number → Guard; Guard claim param list).

**Workflow SUB · Error Handler, nodes in order:**
- Path A: `Error Trigger` → `Describe the crash` (01) → `Record + release` (Postgres 02, On Error: continue regular output, Always Output Data) → `Join crash + result` (Merge by position, inputs: Describe, Record) → `Build alert` (03) → `Slack: crash alert` (Execute Workflow → SUB · Notify Slack, `P6XQfciNsSq2ISqv`).
- Path B: `Every 20 minutes` (Schedule, minutes interval 20) → `Release stuck tickets` (Postgres 04) → `Sweep result` (05) → `Anything released?` (IF `skip` is false) → `Log sweep` (Execute Workflow → SUB · Log Automation Event `MSAn7N1X66i3Jk9K`) → `Slack: sweep alert` (SUB · Notify Slack).
- Numbered sticky notes per stage (user rule: sticky notes, not node groups). Workflow description states its purpose.
- **SUB · Error Handler has no error workflow of its own** (n8n doesn't loop, and a crash here must not re-trigger itself).

- [ ] **Step 1:** Export the live versions of the 11 modules + Guard (CLI `export:workflow`) and diff against `workflows/`; stop and tell the user if any live draft differs (an unsaved editor change would be overwritten). Note which are published.
- [ ] **Step 2:** Build the new/changed JSON with the builder; validate each with the n8n MCP `validate_workflow`.
- [ ] **Step 3: Ask the user**, then import (Error Handler first, then Guard, then the modules). Re-publish exactly the workflows that were published before, plus SUB · Error Handler (`publish_workflow`). Check with `get_workflow_details`: every module's `settings.errorWorkflow === 'subErrorHandler1'`, active states as before.
- [ ] **Step 4:** Re-export everything into `workflows/` and run the match check (live nodes = export = code-nodes files, no pins).
- [ ] **Step 5:** Playwright: open the Error Handler canvas, check nodes, wiring, sticky notes, no warnings; delete the snapshot files.

### Task 6: End-to-end tests (real runs)

- [ ] **Step 1: Sweep, no side effects:** `execute_workflow` on SUB · Error Handler with `triggerNodeName: 'Every 20 minutes'` → the sweep finds nothing (or reports the real stuck count; show it) → no log row when 0.
- [ ] **Step 2: Sweep with a stuck test ticket (ask first; sends 1 Slack):** insert a `processing` row `source 'shopify', event_id 'e2e-p5-sweep'`, `last_received_at = now() - interval '25 minutes'`; run the sweep → row `failed`, one `error-handler` log row (`processed_events/sweep`), Slack alert. Leave the row (test id) or delete with approval.
- [ ] **Step 3: Crash test (ask first; creates a throwaway workflow and sends 1 Slack):** import `TEST · Crash on purpose` (id `testCrashOnPurp1`): Webhook (path `test-crash`, raw body) → Add run number → Guard → Code node that throws `Error('Crash test on purpose')`, Settings → Error workflow = `subErrorHandler1`. Publish; send a signed delivery with `tests/send_webhook.py` (webhook id `e2e-p5-crash-1`, topic `orders/create`, a test body) → expect: the HTTP reply is 500; one `automation_logs` row `workflow_name 'TEST · Crash on purpose'`, `workflow/crashed`, node `Crash here`; the ticket `e2e-p5-crash-1` is `failed` with `run <id> crashed at Crash here`; one Slack alert ending "…will be processed."
- [ ] **Step 4:** Send the **same** delivery again → the Guard says `process` (retry of a failed delivery), it crashes again, a second log row; ticket `failed` again with the new run id. This proves a Shopify retry is no longer lost.
- [ ] **Step 5:** Unpublish the throwaway workflow and **ask** to delete it (archive + delete). Record all results with real ids in `tests/test-results.md`.

### Task 7: Security review, docs, editor tests, teaching

- [ ] **Step 1:** Security (CLAUDE.md J): differential-review of the Guard change + new SQL (focus: release scope = Review Focus 1, PII in logs/Slack, the Error Handler can't be triggered from outside); write `docs/security/2026-12-10-phase-5-error-handler-review.md`; fixes only with approval.
- [ ] **Step 2:** Docs: `code-nodes/README.md` (sub-error-handler section + Guard change), `workflows/README.md` (new row), `docs/setup-guide.md` (import order: Error Handler before modules; publish it; what the sweep does), `.superpowers/sdd/…/progress.md`.
- [ ] **Step 3:** `manual test cases/PHASE-5-ERROR-HANDLER-EDITOR-TESTS.md` (CLAUDE.md rules: quick-run tests reaching every ending: crash released, crash nothing to release, trigger failure, log write failed, sweep released, sweep nothing; pinned Error Trigger data so they run from the editor; expected results checked with the harness).
- [ ] **Step 4:** Teaching steps 1–3 (story, plain explanation, flowchart artifact `artifacts/phase-5-error-handler.html`, publish, index row), then 4–7 with the user.
- [ ] **Step 5:** Full suite: `node --test --test-concurrency=1 tests/sub-workflows/*.test.js tests/module-*/*.test.js` → all pass. No staging; the user commits.
