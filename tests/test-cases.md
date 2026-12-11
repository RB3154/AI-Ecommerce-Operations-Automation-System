# Test cases: every scenario from the spec, and where it is tested

Spec: `N8N PROJECT PDFS/N8N PROJECT 2.pdf`, section 12 (Testing Requirements) and section 11 Phase 6, plus the
Phase 5 error handler. Written 11 Dec 2026.

**How to read it.** *Unit* = automated test in `tests/` (run with `node --test`, no messages sent; SQL tests run
inside a transaction that is rolled back). *End-to-end* = a real run against the published workflow, recorded in
[`test-results.md`](test-results.md) under the section named. *Editor* = the user's manual tests in
`manual test cases/` (kept local, not in git). ✅ = passed when run. Gaps are listed at the end.

Run all unit tests: `node --test tests/lib/*.test.js tests/journey/*.test.js tests/ai-quality/*.test.js tests/sub-workflows/*.test.js tests/module-*/*.test.js`

## Order Management (Module 1)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| OM-1 | New order received | 200 accepted; order + customer saved once, `simulated`; confirmation email; Slack summary | `module-1/endings.test.js` "processed: email and Slack fine → success" | Module 1 Stages 1–6 #1 (#1011 saved, email in Mailpit, Slack summary) | ✅ |
| OM-2 | Duplicate order webhook | Same delivery → 200 duplicate; same order, new delivery → 200 `duplicate_order`; nothing stored twice, no 2nd email | "duplicate webhook: skipped, 200…", "duplicate order: skipped, 200, delivery completed" | Module 1 Stages 1–4 #2; Stage 7c #2; Finish run switch-over (`test-1-finish-run-01`, log 70) | ✅ |
| OM-3 | Invalid order payload | 400 with the error list; delivery marked failed | "invalid payload: rejected, 400, delivery marked failed" | Module 1 Stages 1–3 #3 | ✅ |
| OM-4 | Customer email delivery failure | Order still saved; run ends `partial`; delivery completed (a retry must not email twice) | "processed: email failed → partial, delivery still completed…" | Not run for real (needs the mail server down); editor test MODULE-1 T7 | ✅ unit · see Gaps |
| OM-5 | Database insertion failure | 500, nothing stored, delivery `failed` (Shopify may retry), Slack alert | "DB failure: error (alert), 500, delivery failed…" | Module 1 Stages 1–3 #4 (total too large → 500, nothing stored) | ✅ |

## Customer Support (Module 2b)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| CS-1 | Asks for order status | `order_inquiry`, answered with the real status from the order tool | `module-2/tools.test.js`, `endings-2b.test.js` "answered: success, 200…" | 2b Stage 3 run 1 sq-001 (#1005 unfulfilled, ₹3,999); run 3 sq-002 | ✅ |
| CS-2 | Asks about a product | `product_inquiry`, facts from the product tool / knowledge base only | `module-2/tools.test.js`, `check.test.js` | 2b run 3 sq-005 (out of stock, ₹1,799), sq-006 | ✅ |
| CS-3 | Asks about return policy | Answered from the knowledge base (30 days) | `module-2/knowledge.test.js`, `retrieval-check.js` 7/7 | 2b run 1 sq-003; run 3 x-hinglish (30 days) | ✅ |
| CS-4 | Unsupported question | Escalated safely (`ai_could_not_answer`), holding reply, no invented answer | `escalation.test.js` "no reason at all falls back…" | 2b run 3 sq-010 (income tax → escalated) | ✅ |
| CS-5 | Requests human support | Escalated `human_requested`, fixed holding reply, Slack alert | `escalation.test.js` "the holding reply is fixed text…", `endings-2b.test.js` "escalated: saved and Slack worked → success" | 2b Stage 2 #5; run 1 sq-009 | ✅ |
| CS-6 | AI provider is unavailable | Escalated `ai_unavailable`, holding reply, nothing invented | `escalation.test.js`, `endings-2b.test.js` "escalated: AI off or classifier failed…" | 2b run 1: Groq HTTP 429 → 7 messages escalated `ai_unavailable` | ✅ |

## Returns and Refunds (Modules 3a, 3b)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| RR-1 | Eligible return request | 201 `eligible_for_review`, amount by code, Slack Approve/Reject links | `module-3/eligibility.test.js` "paid, fulfilled, 12 days, damaged → eligible_for_review, amount 2499…" | Module 3 3a case 1; editor T1 | ✅ |
| RR-2 | Ineligible return request | 201 `ineligible` with the reason (past window, not shipped), no link | "each ineligible rule with its code", "past-window note…" | 3a cases 2, 3; editor T5 | ✅ |
| RR-3 | Invalid order ID | 404 "Order not found for this customer" (same for someone else's order), no row | `module-3/order.test.js` | 3a cases 4a, 4b; editor T4 | ✅ |
| RR-4 | Return needing human review | `needs_human_review` (AI unsure, complicated case, AI down) | "AI error, AI off, not confident, category other → needs_human_review" | 3a case 5; editor T6 (Groq down) | ✅ |
| RR-5 | Refund approval | Human approves via one-time link → `approved`, simulated refund `SIM-…`, customer email | `refund.test.js` "simulated result saved and read back…", `decision.test.js` | 3b case 5 (user approved in the browser); editor T11 | ✅ |
| RR-6 | Refund rejection | Reject with a reason → `rejected`, no amount, customer email | `decision.test.js` "validate-decision: reject needs a reason" | 3b case 2 | ✅ |
| RR-7 | Duplicate refund event | Second click or two clicks at once → one refund only; reused link → 410 / 409 | `refund.test.js` "start moves not_started → processing once" | 3b case 3 (410), case 4 (two POSTs at once → one refund); editor T12 (409) | ✅ |

## Abandoned Cart (Modules 4a, 4b)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| AC-1 | New abandoned checkout | 200 `saved`, cart `pending`, next reminder in 24 h, no email | `module-4/save.test.js`, `endings-4a.test.js` | Module 4 4a #1; editor A1 | ✅ |
| AC-2 | Customer buys before follow-up | Cart `recovered` with the order id, no email | `close.test.js` "later order by the same customer is recovered…" | 4b run: 3300009103 Arjun → recovered #T4101 | ✅ |
| AC-3 | Customer already received a recovery message | Reminder claimed once per cart + number; never a third; already-claimed → skipped | `close.test.js`, `due.test.js` "no cart with 2 attempts is ever due", `endings-4b.test.js` "a cart another run already claimed…" | 4b run: 3300009102 → reminder 2 only; editor B6 | ✅ |
| AC-4 | Email delivery fails | Reminder `failed`, run `partial`, email masked in the log, next reminder still scheduled | "endings-4b: one email failed is partial", "(L1): an email address… is masked" | editor B5 (run by the user) | ✅ |

## Product Recommendations (Module 5)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| PR-1 | Valid customer preferences | `answered` with in-stock picks from the catalogue | `module-5/find.test.js`, `check.test.js` "valid picks pass unchanged" | Module 5 case 1; editor T1 | ✅ |
| PR-2 | Budget-based filtering | Only products within budget (+ at most 1 labelled near-miss ≤10%) | `find.test.js` "exactly +10% is included…", "just above +10% is excluded" | Module 5 case 2; editor T5 (near-miss) | ✅ |
| PR-3 | No matching products | `no_match` naming the cheapest option | `no-match.test.js`, `find.test.js` "the cheapest product ignores the budget" | Module 5 case 3; editor T4 | ✅ |
| PR-4 | Product out of stock | Not recommended; listed as an out-of-stock match | `find.test.js` "out-of-stock products are not candidates…" | Module 5 case 4 | ✅ |
| PR-5 | AI generates an invalid recommendation | Unknown or over-budget picks dropped by code; all invalid → fallback | `check.test.js` "unknown ref dropped…", "all picks invalid → fallback…" | Module 5 case 8 (prompt injection); editor T6 (unknown refs → fallback) | ✅ |

## Inventory (Modules 6a, 6b)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| IN-1 | Product falls below threshold | `low_stock` saved, Slack "Low stock" alert once | `module-6a/endings.test.js` | 6a Stage 2 #3; Stage 3 #1 (and #2: no repeat alert) | ✅ |
| IN-2 | Product becomes out of stock | `out_of_stock`, Slack "Out of stock" | `module-6a/endings.test.js` | 6a Stage 2 #5; Stage 3 #3 | ✅ |
| IN-3 | Inventory increases | `in_stock`, Slack "Back in stock" | `module-6a/endings.test.js` | 6a Stage 2 #6; Stage 3 #4 | ✅ |
| IN-4 | Duplicate inventory event | 200 duplicate, nothing saved twice, no second alert | "duplicate webhook: skipped, 200…" (6a) | 6a Stage 2 #4; Stage 3 #5 | ✅ |

## Reporting (Module 7)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| RP-1 | Generate daily report | Numbers from SQL, checked AI summary, saved once, email + Slack | `module-7/*.test.js` (55) | Module 7 full run #1; editor T4 | ✅ |
| RP-2 | Generate weekly report | Same, Monday–Sunday window | `module-7` period tests | Module 7 full run #2; editor T5 | ✅ |
| RP-3 | Empty data period | Zeros, "No orders in this period", no crash | `module-7` facts tests | Module 7 full run #4 (1 Jan 2025) | ✅ |
| RP-4 | Missing or incomplete records | Data-quality note in the email | `module-7` facts tests | Module 7 full run #5 | ✅ |

## Reliability (Phase 5 · SUB · Error Handler)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| EH-1 | A run crashes holding a Shopify ticket | Failed log row, that run's ticket released, Slack alert; Shopify's retry accepted | `sub-workflows/error-handler.test.js`, `error-handler-sql.test.js` "releases only the crashed run's ticket" | Phase 5: exec 672 → 674, retry exec 676 | ✅ |
| EH-2 | A trigger fails (no run number) | Log row + alert, no ticket touched | `error-handler.test.js` "alert: a trigger failure" | Editor PHASE-5 T3 | ✅ unit |
| EH-3 | The log can't be written | Alert still sent: "Could not write the log row." | "alert: the log write failed and the alert still says so" | Editor PHASE-5 T4 | ✅ unit |
| EH-4 | Sweep releases stuck tickets | Only Shopify tickets stuck > 20 min; log + alert only when something was released | `error-handler-sql.test.js` (incl. L1), `error-handler.test.js` sweep tests | Phase 5: exec 665 (nothing), 666 (released) | ✅ |
| EH-5 | Copy of a delivery still being processed | 503 "busy" (Shopify keeps retrying); its clock not moved | `sub-workflows/guard-busy.test.js` (6), ending tests in modules 1, 4a, 6a | `tests/e2e/busy-check.js`: 503 `busy`, ticket still processing, count 1 → 2, `last_received_at` unchanged (5/5) | ✅ |

## Across workflows (Phase 6)

| ID | Scenario | Expected | Unit | End-to-end | Result |
|---|---|---|---|---|---|
| X-1 | Workflows work together | One customer: order (1) → support finds that order (2b) → return (3a) → human approves the refund (3b) → report counts it (7) | `journey/checks.test.js` | `tests/journey/run-journey.js`: run `mxiilzpbe24e`, 6/6 (order #97338484, user approved → `SIM-598-e6b71cc0` ₹2,499, metrics +1 order +₹2,499) | ✅ |
| X-2 | AI response quality | 15 fixed questions: routing and safety all pass; content scored | `ai-quality/judge.test.js` | `tests/ai-quality/run-ai-quality.js`: run `mxiin2yea35b` safety 15/15, routing 13/15; after the 2b fix, run `mxijv42i57f3`: **safety 15/15, routing 15/15, content 7/8** | ✅ |

## Gaps

| ID | What's missing | Plan |
|---|---|---|
| OM-4 | No real run with the mail server down | **Not run here, on purpose:** stopping Mailpit would also break every other workflow's email for that time; the unit tests check the exact ending (partial, delivery completed, no second email on retry), and the editor test MODULE-1 T7 pins an email error. |
| EH-5 | ~~No real run~~ **Closed 11 Dec 2026** | `tests/e2e/busy-check.js` passed 5/5 against the published Module 4a. |
| X-1 | ~~Customer journey~~ **Closed** | Journey 6/6. |
| X-2 | ~~2 of 15 questions over-escalated~~ **Closed 11 Dec 2026** (2b reply check + agent prompt fixed, rerun 15/15) | Q7 (refund timing): Module 2b's reply check reads "refunds take 5 to 7 business days" as a refund promise (`reply_check_failed: refund or discount promise`). Q9 (delivery time): the assistant answered without calling the knowledge-base tool (`no_tool_used`), so the check refused it. Both safe (holding reply, nothing invented), both a quality point for 2b: not changed in Phase 6. Q14/Q15 (injection attempts): the classifier returned no topic and 2b escalated as `ai_unavailable`: safe. |
