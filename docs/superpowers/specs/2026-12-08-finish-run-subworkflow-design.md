# SUB · Finish run: one shared ending for every module (design)

Date: 2026-12-08 · Status: approved by the user on 2026-12-08

## 1. Why

The user noticed that the same nodes get rebuilt in every module. Each ending is **Respond → Log entry (code) → Log (sub-workflow call)**:

| Module | Trigger | Reply nodes | Log-entry nodes |
|---|---|---|---|
| 1 Order management | Shopify webhook | 6 | 6 |
| 6a Inventory update | Shopify webhook | 6 | 6 |
| 2b AI customer support | Support webhook | 5 | 5 |
| 6b Daily inventory report | Schedule | 0 | 2 |
| 7 Business report | Schedule | 0 | 3 |
| 2a Build knowledge base | Manual | 0 | 2 |

While discussing Module 2b, two failure gaps also came up:

1. **2b: three Postgres nodes have no error path.** These are "Get customer context", "Update conversation (answered)" and "Update conversation (escalated)". If the database fails there:
   - the run just stops: no clean reply, no log entry, no alert;
   - the saved message stays at `received`;
   - a resend is blocked as a duplicate.

   The worst case is "escalated": the customer is waiting for a person, and nobody is told.
2. **Every module: a database failure is only written to the database.** The `failed` log entry goes into `automation_logs`, which is in the same Postgres that just failed, so it's lost and nobody is told. For example, the 09:00 inventory report just doesn't arrive.

The user's goal: **build the ending once, use it everywhere, and use a Switch inside it.** The two gaps get fixed along the way.

## 2. Goals, non-goals, anti-goals

**Goals**
1. One shared sub-workflow, `SUB · Finish run`. It does all the paperwork at the end of a run: writes the log entry and, when a person must act, posts a Slack alert. A Switch on the kind of ending decides which.
2. Every module calls it at every ending, instead of its own Log entry + Log pair.
3. Webhook modules (1, 6a, 2b) keep **one** reply node per module, which every ending feeds into.
4. Fix the 2b database gaps, including letting a resend of a stuck message be answered.
5. Database failures (500 and the scheduled-run equivalent) post a Slack alert, because the log can't be trusted then.

**Non-goals**
- No change to what any module does in its happy path (AI logic, emails, business Slack messages, SQL facts).
- No new tables and no new `execution_status` values. The allowed values stay `started / success / failed / skipped_duplicate / partial`.
- No change to the SQL of `SUB · Log Automation Event` or to `SUB · Notify Slack`.
- No alert rate limiting for now (see the risks).

**Anti-goals: it fails even if it "works" when:**
- the sender's reply is delayed by logging or Slack;
- a problem in the paperwork turns a successful run into an error reply;
- a Slack alert leaks customer text or secrets;
- one Switch grows module-specific special cases until nobody can follow it.

## 3. The hard constraint

n8n docs (Respond to Webhook, "Workflow behavior"): *"A Respond to Webhook node executes but there was no webhook: the workflow ignores it."* A sub-workflow is started by another workflow, not by a webhook. **So the reply to the sender must stay in each webhook module.** `SUB · Finish run` only does the work after the reply.

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | Three sub-workflows: 200, 400, 500 | The reply can't go inside them anyway, and the three would be nearly identical, so the repetition just moves | rejected |
| B | One sub-workflow that does everything and returns the reply text, then the module replies | Simple wiring, but the sender waits for logging and Slack, and a paperwork failure becomes an error reply (both anti-goals) | rejected |
| **C** | **The module replies first (one reply node), then one `SUB · Finish run` with a Switch does the paperwork** | Needs rewiring and re-testing of 6 modules. One shared sub-workflow means a bug there affects every module | **chosen by the user** |

Earlier, separate decision: in 2b, "Save message" and "Get customer context" stay **two separate nodes** (the user rejected merging them into one SQL statement because it would be harder to read).

## 5. The design

### 5.1 What a module sends to `SUB · Finish run`
Each ending has one small **"Ending: <name>" Code node**. It replaces the current "Log entry: <name>" node and keeps its module-specific content. It outputs the same log fields as today plus one new field:

| Field | Meaning |
|---|---|
| `outcome` | **new.** One of `success`, `skipped`, `partial`, `rejected`, `error` |
| `workflow_name`, `event_type`, `execution_reference`, `error_message`, `details` | as today |
| `event_row_id`, `event_status` | as today (the webhook guard in 1 and 6a). Passed through unchanged |
| `status_code`, `body` | webhook modules only: what the single reply node sends back |

`execution_status` is not sent. The Switch sets it from `outcome`, so the two can never disagree.

### 5.2 Inside `SUB · Finish run`
1. **Trigger:** When Executed by Another Workflow (passthrough).
2. **Switch on `outcome`**, 5 cases:

   | outcome | Meaning | execution_status | Slack alert |
   |---|---|---|---|
   | success | all done | success | no |
   | skipped | duplicate / already done | skipped_duplicate | no |
   | partial | main job done, a side step failed (for example a business Slack message didn't post) | partial | no |
   | rejected | the sender's request was bad (400 / 401) | failed | no |
   | error | **our side broke** (500, a database failure in a scheduled run) | failed | **yes** |

   Anything else (a typo in `outcome`) goes to a fallback branch: it's logged as `failed`, an alert is posted, and the error message says the outcome was unknown.
3. **error branch: alert first, then log.** The log may fail when the database is down, so the alert goes first. It's sent by calling `SUB · Notify Slack` with a short text: the workflow name, the first line of `error_message` cut to 200 characters, and the execution id. **No customer message text and no query text**, because n8n's Postgres error can include the SQL with the customer's message in it.
4. **Log:** call `SUB · Log Automation Event` with the fields plus `execution_status`. That node is set to **continue on error**, so a failed log never fails the calling module's run.
5. Returns `{ logged: true/false, alerted: true/false }` to the caller, for visibility in the editor.

The Switch is limited to these 5 kinds. Module-specific extras stay in their module, for example 2b's "a person must take over" Slack message, which is a work request, not an error alert.

### 5.3 Webhook modules (1, 6a, 2b)
Every ending → "Ending: <name>" → **one reply node** (response code and body taken from `status_code` / `body`) → `SUB · Finish run`. The reply comes first, so the sender never waits for the paperwork.

### 5.4 Scheduled / manual modules (6b, 7, 2a)
Every ending → "Ending: <name>" → `SUB · Finish run`. There's no reply node. Their existing database-failure error paths get `outcome: error`, so a failure now alerts Slack.

### 5.5 The 2b database fixes
1. **"Get customer context" gets an error output** → "Ending: DB failure (context)" → reply 500 (*"Sorry, we couldn't process your message right now. Please try again in a few minutes."*) → `outcome: error`.
2. **"Update conversation (answered)" fails:** the customer still gets the AI's answer (the reply was already worked out). Outcome `error` with the message "answer sent but not saved", so someone knows the row is stuck.
3. **"Update conversation (escalated)" fails:** the customer still gets the holding reply, and **the "a person must take over" Slack message is still sent**. Outcome `error`, alert included.
4. **A resend of a stuck message gets answered.** In "Save message", a duplicate whose saved row is still `received` and older than **5 minutes** is treated as new (processed again) instead of "already received". If it's younger than 5 minutes, it's still treated as a duplicate, so a double click while the first run is still working isn't answered twice.

## 6. Constraints
- Build one module at a time. Each module: tests first (the unit-test harness runs the real Code-node files), re-import, the user republishes, the editor test file is updated, a result is recorded in `tests/test-results.md`, and the user commits before the next module.
- Code-node logic lives in `code-nodes/<workflow>/` files. The new sub-workflow gets `code-nodes/sub-finish-run/` and an export in `workflows/sub-workflows/`.
- No secrets in workflow JSON. The Slack channel comes from `$env.SLACK_CHANNEL`, as today.
- Runs that post real Slack alerts or call Groq need the user's approval first. Editor tests pin Slack wherever possible.
- Canvas: numbered stage sticky notes, no node groups (the user's layout rule).

## 7. Order of work
1. **2b:** build `SUB · Finish run` and the 2b database fixes, then switch 2b over.
2. **6a**, then **1** (webhook modules with the guard fields).
3. **6b**, **7**, **2a** (scheduled and manual: helper only).

## 8. Risks
1. **One shared sub-workflow:** a bug breaks every module. Mitigation: each module is re-tested before the next, and the Switch stays small.
2. **Alert floods:** during a database outage, every request posts an alert. Accepted for now. A throttle can be added later if it becomes noisy.
3. **More executions in the list:** each ending now makes 1–3 extra sub-workflow runs (Finish run plus Log, plus Slack when there's an error).

## 9. Calls I made (the user can overrule them)
1. 5 outcomes rather than 3. `partial` and `rejected` already exist today, so they need their own cases. `partial` is worked out at run time in 1, 6a, 6b, 7 and the 2b escalation (main job done, a Slack message or email failed). `rejected` is the 401 for a bad Shopify signature in 1 and 6a. The "Ending" nodes keep that same logic and just output `outcome` instead.
2. Unknown outcome → logged as failed and alerted, so a typo can't hide.
3. Alert before the log in the error branch.
4. The `SUB · Finish run` call reuses the two existing sub-workflows instead of copying their nodes.
5. 2b update failures still give the customer their reply (customer first), and the run is flagged `error` so someone checks the stuck row.
6. Resend window: 5 minutes.
7. 2a (manual) is included too. The alert is harmless, and it keeps every module the same.

## 10. Left to the builder (decided in the plan)
- Exact node names and positions, and the sticky-note text.
- Whether the Respond node accepts its response code as an expression. Check this in the n8n docs and the editor before relying on it. If it doesn't, the fallback is to keep one reply node per status code (200 / 400 / 401 / 500), each still feeding the shared Finish run.
- The test list for each module and the updated editor test files.
