# SUB · Finish run → Module 6b switch-over: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Module 6b's 2 endings go Ending node → SUB · Finish run, so a database failure also alerts Slack.

**Architecture:** the 6a/Module 1 pattern without the reply part. 6b runs on a schedule (or by hand), so there's no webhook, no Reply node and no delivery to mark (`event_row_id` and `event_status` stay null). With no reply, both endings go straight to Finish run.

**Spec:** `docs/superpowers/specs/2026-12-08-finish-run-subworkflow-design.md` (section 7, step 4)

## Global Constraints
- Same as before: outcome → status mapping, alert before log, no secrets, the user publishes and commits, ask before anything posts to Slack or uses Groq.
- **Never stage anything in git:** rename with a plain `mv`.
- Patch the live export. The AI, Groq, Slack-report and trigger nodes are kept exactly as they are; only their positions change.

### Task 1: Ending nodes and tests
- Rename `code-nodes/module-6b-daily-inventory-report/log-entries/` → `endings/`.
- Create `tests/module-6b/endings.test.js`.

| File | Ending node | outcome |
|---|---|---|
| db-failure | Ending: DB failure | **error** (Slack alert, then log). Text `'Inventory snapshot query failed: ' + reason`, using the shared reason helper. |
| report-sent | Ending: report sent | success, or partial if Slack failed |

Neither ending has reply fields.

- [ ] **Step 1:** write the tests (both endings, Slack ok / Slack failed, 4 error shapes) → expect FAIL.
- [ ] **Step 2:** change the 2 files → expect them to pass, plus the full suite.

### Task 2: Patch, import, publish
- **Remove (4 nodes):** `Log entry: DB failure`, `Log: DB failure`, `Log entry: report sent`, `Log: report sent`.
- **Add (3 nodes):** `Ending: DB failure`, `Ending: report sent`, `Finish run`.
- **Wiring:** Get inventory snapshot error output → Ending: DB failure → Finish run; Slack: daily report → Ending: report sent → Finish run.
- **Node count:** 14 − 4 + 3 = **13** working nodes, plus the sticky notes, laid out on the same grid as before.
- [ ] Export and check, patch, import and verify (0 differences), export to the repo, update the READMEs.

### Task 3: Check, editor test file, records
- [ ] **Real run (only with the user's OK):** "Run now" posts the real daily report to Slack and calls Groq. Otherwise the check relies on the unit tests and the editor tests.
- [ ] Write `manual test cases/MODULE-6B-EDITOR-TESTS.md` with about 5 tests:
  1. report sent: real Slack and Groq;
  2. AI fails → fallback (pinned);
  3. Slack fails → partial (pinned);
  4. DB failure → alert;
  5. schedule trigger: the cron settings, checked by hand.
- [ ] Update test-results and the ledger.
