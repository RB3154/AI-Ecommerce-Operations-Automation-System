# SUB · Finish run → Module 2a switch-over: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Module 2a's 2 endings go Ending node → SUB · Finish run, so a failed knowledge-base rebuild alerts Slack. After a failure in the clear/insert steps, the `support_kb` collection may be empty, so someone must act.

**Architecture:** the 6b/7 pattern. It's a manual run: no reply and no delivery to mark. Both endings go straight to Finish run.

**Spec:** `docs/superpowers/specs/2026-12-08-finish-run-subworkflow-design.md` (section 7, last step)

## Global Constraints
- Same as before, plus **`support_kb` is protected:** no rebuild runs without the user's approval (a run clears and rewrites the collection).
- **Never stage anything in git** (plain `mv`).
- Patch the live export. The trigger, SQL, chunking, Ollama check, clear, insert (with its embeddings and loader sub-nodes), count and verify nodes are kept exactly as they are; only their positions change.

### Task 1: Ending nodes and tests
- Rename `code-nodes/module-2a-build-knowledge-base/log-entries/` → `endings/`.
- Replace `tests/module-2/logs-2a.test.js` with `tests/module-2/endings-2a.test.js`, keeping all 7 cases and checking `outcome`.

| File | Ending node | outcome |
|---|---|---|
| rebuilt | Ending: rebuilt | success |
| failure | Ending: failure | **error** (Slack alert, then log). The message still names the failed step. |

- [ ] Tests → expect FAIL. Change the 2 files → expect PASS, plus the full suite.

### Task 2: Patch, import
- **Remove (4 nodes):** `Log entry: rebuilt`, `Log: rebuilt`, `Log entry: failure`, `Log: failure`.
- **Add (3 nodes):** `Ending: rebuilt`, `Ending: failure`, `Finish run`.
- **Wiring:** all 5 error outputs and the false output of All chunks stored? → Ending: failure; All chunks stored? true → Ending: rebuilt; both endings → Finish run.
- **Node count:** 15 − 4 + 3 = **14** working nodes, plus the sticky notes.
- [ ] Export and check, patch, import and verify, export to the repo, and add the missing Module 2a sections to both READMEs.

### Task 3: Editor test file, records
- [ ] **No real run without approval** (it rewrites `support_kb`).
- [ ] Update `manual test cases/MODULE-2A-EDITOR-TESTS.md`: node names, the failure tests (now a real Slack alert), and expected results checked again against the real files.
- [ ] Update test-results and the ledger.
