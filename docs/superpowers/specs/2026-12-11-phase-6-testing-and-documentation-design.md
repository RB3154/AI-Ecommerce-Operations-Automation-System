# Phase 6 · Testing and Documentation: design

Status: **approved by the user on 2026-12-11**. Builder check: done by Claude reading it as the builder (no subagent); table and field names checked against `database/schema.sql`.
Spec: `N8N PROJECT PDFS/N8N PROJECT 2.pdf`, section 11 "Phase 6", section 12 "Testing Requirements", section 13 "Final
Deliverables", section 14 "Definition of Done".

## 1. Intent

All 7 modules, the shared sub-workflows and the central error workflow are built, published and committed. Phase 6
proves the system works **as a whole** and makes it easy to understand and show. The audience is the spec's: store
owners, AI-automation agencies, freelance clients and employers looking at this as a portfolio project. Success means:
someone can read the README, run the setup, watch one customer go through the whole system, and see evidence for every
test scenario the spec lists.

## 2. Goals (from spec section 11, Phase 6)

1. Every workflow tested on its own: already true (550 automated tests plus per-module end-to-end runs). Phase 6 makes
   this **visible** with a test map.
2. Workflows tested **together**: a new, rerunnable customer-journey script.
3. Failure scenarios and duplicate webhook events: mostly covered per module; the test map shows the evidence and
   any gap is filled.
4. **AI response quality**: a new fixed question set (the user chose option A, not Ragas).
5. Setup **and deployment** documented.
6. Architecture diagram.
7. Demonstration scenarios for the user's video (the user records it).

## 3. Non-goals and anti-goals

- **Non-goals:** no new business workflows; no Ragas (still on hold); no Prometheus/Grafana (parked); no live Shopify;
  no CI pipeline; no new dependencies (Node and Python standard library only, plus what the repo already uses).
- **Anti-goals:** a test reported as passing that wasn't run; a script that approves a refund; a secret printed or
  committed; test runs that silently pollute data the user can't tell apart; AI scores presented as exact facts.

## 4. Approaches considered

- **AI quality.** A: a fixed question set checked by code (chosen). B: Ragas (richer scores, needs Python packages and an
  AI judge; on hold). C: skip and only document existing checks. A was chosen because it's quick to rerun, needs no new
  tools, and its checks are deterministic.
- **Workflows together.** A: a rerunnable script that drives the real published workflows and checks the database after
  each step (chosen). B: a written walkthrough done by hand. A was chosen because it can be rerun after any change and
  shows a real chain.
- **Report step of the journey (Claude's call).** Running the real Module 7 for today would save today's daily report
  early: the `reports` table allows one row per type and day (`ON CONFLICT DO NOTHING`), so tomorrow's real 09:15 report
  for today would be skipped. The journey therefore runs Module 7's own metrics SQL
  (`code-nodes/module-7-business-report/02-get-business-metrics.sql`) for today's window, read-only. A full Module 7
  run is in the demo scripts.

## 5. Deliverables

### 5.1 Test map: `tests/test-cases.md`
Every scenario in spec section 12 (about 45, grouped by module), plus the Phase 5 error-handler scenarios. One row each:
scenario, expected behaviour, where it is tested (unit test file + test name, end-to-end row in
`tests/test-results.md`, editor test id), result. Rows with no evidence are listed as **gaps**; each gap is either
filled (a new unit test, or an end-to-end run with the user's approval) or recorded with the reason it can't be tested.
This is the spec's `tests/test-cases.md`.

### 5.2 Customer-journey script: `tests/journey/run-journey.js`
One command walks a made-up customer through five workflows, in order, the way Shopify and the website would call them:

| Step | Workflow | What is sent | Checked in the database (and Mailpit) |
|---|---|---|---|
| 1 | Module 1 · Order Management | signed `orders/create` for a new journey order (1 pair of running shoes) | order + customer saved once, `simulated`; confirmation email in Mailpit |
| 2 | Module 2b · AI Customer Support | "Where is my order #…?" from the same email | `support_conversations` row with `detected_intent = order_inquiry` and `conversation_status = answered` (not escalated); the reply names that order and its real status (status read from the database, not trusted from the AI) |
| 3 | Module 3a · Return Requests | return of that order's item, reason "too small" | `return_requests` row for that order with `eligibility_status = eligible_for_review` and `approval_status = pending`; Slack approval message sent |
| 4 | Module 3b · Refund Decision | **nothing: the script waits** for the user to click Approve in Slack (polls up to 15 minutes) | `approval_status = approved`, `refund_status = simulated`, `refund_reference` starts with `SIM-`, `refund_amount` = the shoe price from the order (code-calculated); customer email in Mailpit |
| 5 | Module 7 · Business Report (its SQL) | Module 7's metrics query for today, read-only | today's numbers include the journey order and its refund amount |

Rules:
- Each run uses fresh ids (order number, webhook id, email `journey-<run>@example.com`), so runs never collide and
  journey rows are easy to find. The duplicate check is part of step 1: the same delivery is sent a second time and
  must be answered as a duplicate with nothing saved twice.
- It prints one line per step (pass/fail + the key values) and stops at the first failure with what it expected and
  what it got.
- It reads secrets from `.env` at runtime and never prints them. It sends real messages (Mailpit emails, Slack
  alerts), so **Claude asks before each run**.
- It never approves a refund: step 4 only waits. If nobody clicks within 15 minutes it stops with "not decided".
- Known effect, accepted: the journey order and refund are counted in the next real daily report (mock data, marked
  `simulated`).

### 5.3 AI question set: `tests/ai-quality/`
About 15 fixed support questions sent to the live Module 2b, covering the spec's support scenarios: order status
(own order, another customer's order, an order that doesn't exist), product questions, return policy, refunds and
payments, an unsupported question, "talk to a human", and two prompt-injection attempts. Each question has
deterministic expectations checked by code:
- the topic 2b chose and whether it escalated;
- **required facts** that must appear (for example "30 days" for the return policy, the right order status);
- **forbidden content** that must not appear (prices not in the catalogue, another customer's data, made-up policy
  numbers, links not on the allow list).

The report gives a score per check type and lists every miss with the answer text (customer emails masked). Because AI
answers vary, routing and safety checks must all pass; content checks are reported as a score, not a hard pass/fail.
Runs cost free-tier Groq calls and the escalation questions send Slack alerts, so Claude asks before each run.
The existing `tests/module-2/retrieval-check.js` (knowledge-base search quality) is kept and referenced.

### 5.4 Documentation
1. **`docs/architecture.md`**: one Mermaid diagram of the whole system (triggers → 11 workflows → 5 sub-workflows →
   Postgres / Qdrant / Groq / Ollama / Mailpit / Slack), trust boundaries (signed webhooks, secret headers, one-time
   links), where AI is allowed to act and where code decides, the data tables, and the reliability layer (Guard,
   Finish run, Error Handler). Plus the teaching flowchart artifact (CLAUDE.md teaching steps).
2. **`docs/workflow-documentation.md`**: one section per workflow: trigger, purpose, steps in plain words, endings,
   tables read/written, settings, tests. Links to `code-nodes/` rather than repeating code.
3. **`README.md`** rewritten: what it is and why it matters, the 7 modules in one table, the architecture diagram,
   quick start, the journey demo, how to run the tests, safety rules (simulated refunds, human approval, numbers from
   SQL), status, project layout.
4. **Deployment**: a new section in `docs/setup-guide.md` on running it on one server with Docker Compose: HTTPS
   reverse proxy for webhooks, `WEBHOOK_URL`, secrets, backups of the Postgres and Qdrant volumes, switching
   `APP_MODE=live`. Documentation only; nothing is deployed.
5. **`ai/prompts/README.md`**: an index of every AI prompt (spec deliverable 6), pointing at the files in
   `code-nodes/` where each prompt really lives.

### 5.5 Demo scenarios: `docs/demo-scenarios.md`
One short scenario per module (spec section 14 requires one end-to-end demonstration per module), plus the journey as
the headline demo and one Phase 5 crash demo. Each: what to say, the command to run, what to show on screen (n8n
execution, Mailpit, Slack, DBeaver), the expected result, and how to tidy up. Every command is one that was actually
run during Phase 6.

## 6. Order of work

1. Test map (shows the gaps everything else must fill).
2. Customer-journey script (TDD on its check functions; then one real run with approval).
3. AI question set (TDD on its checks; then one real run with approval).
4. Fill the remaining test-map gaps.
5. Documentation: architecture + diagram, workflow documentation, README, deployment, prompt index.
6. Demo scenarios.
7. Teaching steps (story, plain explanation, system-map flowchart artifact, explain-back, quiz). Phase 6 builds no
   n8n workflow, so there is no editor test file.

## 7. Constraints

- Project rules in `CLAUDE.md` apply in full: ask before runs that send messages, never read `.env` or `.git`, never
  stage or commit (the user commits once), mark simulated results, numbers from SQL or code only.
- Security: the journey and AI scripts handle secrets (read at runtime, never printed) and send untrusted-looking
  text (prompt injection) only to the user's own local system. Security review: `insecure-defaults` is not needed (no
  config change); the scripts get a short Security Guidance check for secret handling and output masking.
- Playwright: check the README's rendered diagram and the artifact in the browser before handing over.

## 8. Left to the builder

File names inside `tests/journey/` and `tests/ai-quality/`, the exact wording of each question and its expectations,
how the scripts share helpers with the existing tests, and the Mermaid layout.
