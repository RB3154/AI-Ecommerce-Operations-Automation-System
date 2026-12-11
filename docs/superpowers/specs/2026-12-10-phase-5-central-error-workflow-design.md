# Phase 5 · Central error workflow — design

Date: 2026-12-10 · Status: **approved by the user on 2026-12-10**

## Intent

The spec (section 6, deliverable 7) asks for one **centralized error-handling workflow** that uses n8n's
**Error Trigger**, records failed executions, alerts an administrator and gives meaningful messages, and it says
"never silently discard important business events".

Today every workflow handles the failures we **expected** (database down, Groq down, email fails) and ends at
SUB · Finish run. But **no workflow is linked to an error workflow**, so an **unexpected** crash (a code bug, a node
without an error path, n8n restarting mid-run) leaves no `automation_logs` row and sends no Slack alert.

Worse, for the three Shopify webhook workflows (Module 1 orders, 4a carts, 6a stock), a crash leaves the delivery's
ticket in `processed_events` stuck at `processing`. When Shopify retries the same delivery, the Guard treats it as a
**duplicate** and skips it: the order, cart or stock change is **silently lost**.

## Decided by the user

1. **Option B:** the error workflow records and alerts **and releases** stuck Shopify tickets, so Shopify's retry
   gets processed.
2. **Both release paths:**
   - **instant:** each ticket is labelled with the run that claimed it, and the error workflow releases exactly
     that ticket when the run crashes;
   - **sweep:** a timed check releases any ticket stuck at `processing` for more than **20 minutes** (a backstop for
     hard crashes, where n8n itself dies and no error workflow runs).

## Goals

- Every **unexpected** crash of any of the 11 module workflows → one `failed` row in `automation_logs` and one Slack
  alert naming the workflow, the node that failed, a short clear error and the n8n execution number.
- A crashed Shopify webhook run (1, 4a, 6a) → its ticket goes from `processing` to `failed`, so the Guard lets
  Shopify's retry through (the Guard already allows a retry of a `failed` ticket).
- A ticket stuck at `processing` for more than 20 minutes → released the same way, logged, and alerted.

## Non-goals

- Retrying the crashed run automatically. Shopify's own retry does that for webhooks; other workflows are rerun by
  a person.
- Changing how expected failures are handled: SUB · Finish run stays exactly as it is.
- The reliability sweep of retries/timeouts across workflows (the next Phase 5 piece, its own design).
- Monitoring dashboards (Prometheus + Grafana stay parked).

## Anti-goals (a failure even if it "works")

- **Double alerts** for one problem (Finish run + error workflow both alerting the same failure).
- **Releasing a ticket that is still being worked on**: that would let a duplicate through and double an order.
- **Personal data in logs or Slack** (emails must stay masked, as in the Module 4 L1 fix).
- **The safety net itself failing silently**: if it can't write the log, the Slack alert must still go out.

## Approaches considered

| | How the stuck ticket is found | Chosen? |
|---|---|---|
| 1. Label each ticket with its run number | exact and instant; needs a new column + the 3 callers pass their run number to the Guard | ✅ (with 2) |
| 2. Timed sweep | catches hard crashes too; slower, a threshold to choose | ✅ (with 1), 20 min, user's choice |
| 3. Both | covers normal and hard crashes | **picked by the user** |

## The design

### One new workflow: "SUB · Error Handler" — my call on the name; it has two triggers

**Path A · Error Trigger** (runs when a linked workflow's automatic run fails):
1. **Describe the crash** (Code): from the Error Trigger data take the workflow name and id, the execution id,
   `lastNodeExecuted`, and the error message. Mask emails, cut the message to 300 characters (a Postgres error
   can contain the whole query). If the Error Trigger data has no execution (a failure *inside a trigger*, which
   n8n reports in a different shape), still alert, with "the trigger failed".
2. **Record + release** (Postgres, one statement): insert a `failed` row in `automation_logs`
   (`workflow_name` = the crashed workflow's log name, `event_type` = `workflow/crashed`, details: node, workflow
   id, execution id, `is_simulated`) **and** update `processed_events` set `status = 'failed'`,
   `error_message = 'run <id> crashed at <node>'` **where `execution_reference` = the crashed execution id and
   `status = 'processing'`**. Returns how many tickets were released. On error: continue (the alert still goes).
3. **Alert** (SUB · Notify Slack): "⚠️ <workflow> crashed at <node>: <message> (execution <id>). Shopify delivery
   released for retry." (last sentence only when a ticket was released; "Could not write the log" when step 2
   failed).

**Path B · Sweep** (Schedule, every 20 minutes):
1. **Release stuck tickets** (Postgres): update `processed_events` set `status = 'failed'`,
   `error_message = 'released by sweep: stuck in processing over 20 minutes'` where `status = 'processing'` and
   `last_received_at < now() - interval '20 minutes'`; return the count and the event types (no ids of customers).
2. If the count is above 0: one `automation_logs` row (`event_type` = `processed_events/sweep`, status `failed`
   — something did go wrong — with the count) and one Slack alert. If 0: do nothing (no log row every
   20 minutes).

### Database change (migration `2026-12-10-phase-5-error-handler.sql`)

- `processed_events.execution_reference TEXT` (nullable; old rows stay NULL) + a partial index
  `WHERE status = 'processing'` on it.
- Also `schema.sql` so a fresh install has it.

### Guard + the 3 callers

- SUB · Shopify Webhook Guard's claim query also writes `execution_reference` = **the caller's** execution id. The
  Guard is a sub-workflow, so its own `$execution.id` is the *sub's* run number, not the one the Error Trigger
  will report. The callers (Modules 1, 4a, 6a) therefore pass their own `$execution.id` into the Guard as a new
  input field, and the claim stores that.
- On a retry of a `failed` ticket the claim overwrites `execution_reference` with the new run's id.

### Linking

- The 11 module workflows get **Settings → Error workflow = SUB · Error Handler** (my call: **modules only**, not
  the 4 sub-workflows; a crashing sub makes its caller fail, so the caller's link already reports it, and linking
  both would alert twice).
- SUB · Error Handler is published (an error workflow must be active to run in production).

### Why no double alerts

The error workflow runs only when a run **fails**. Every expected failure ends at Finish run with the run
finishing successfully (its log row says `failed`/`partial`, but the n8n execution succeeds), so it never reaches
the error workflow. Only crashes do.

## Constraints

- n8n starts an error workflow only for **automatic** runs (webhook, schedule), **not** for manual editor runs. So
  the editor tests can't reach Path A by a manual run; it's tested with a real (published) run that is made to
  crash, using a test-only payload — details in the plan.
- `execution.id` is present only when executions are saved (they are, in this project).
- Threshold choice: no run in this project takes anywhere near 20 minutes (the slowest, 4b, is under a minute even
  with 3 email tries), so a ticket still `processing` after 20 minutes is never a live run.
- Shopify retries a failed delivery several times over a few hours, so a 20–40 minute delay (my correction: I
  said "48 hours" earlier; Shopify's current window is about 4 hours) is well inside it.

## Left to the builder (my calls, check them)

1. The workflow name **SUB · Error Handler** and its log name `error-handler`.
2. Sweep runs **every 20 minutes** and releases tickets older than **20 minutes**, so a hard-crashed ticket is
   released 20–40 minutes after it got stuck. (If you meant "check every 20 minutes and release anything older
   than, say, 10", say so.)
3. Only the **11 module workflows** are linked, not the 4 subs.
4. The sweep logs and alerts **only** when it released something.
5. One alert per crash, no grouping. If a bug made every run crash, Slack would get one message per run; acceptable
   for this project's volumes.
6. Error text: emails masked, 300 characters max, in both the log and Slack.
7. `workflow_name` in the log row uses each module's existing log name (e.g. `cart-recovery`), looked up from a
   small map of n8n workflow id → log name inside "Describe the crash"; an unknown workflow falls back to its n8n
   name, so a crash is never dropped for lack of a name.

## Remaining risks

- A hard crash that also loses the database connection: the sweep still releases the ticket later, but no
  per-crash log row is written for that run (only the sweep's row).
- The 4 sub-workflows aren't linked; a crash inside a sub that its caller ignores (`On Error: continue`) is still
  only visible in that caller's own handling, which is the current behaviour.
