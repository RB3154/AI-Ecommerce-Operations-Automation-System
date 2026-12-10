# Module 3 · Returns and Refund Management: design

Date: 2026-12-10 · Phase 4 (Advanced Business Workflows), first module of the phase · Spec: `N8N PROJECT 2.pdf`, Module 3 and section 12 (Returns and Refunds tests). Files and workflows use the spec number 3.

## Intent and why
A customer of the demo store "Stride & Sound" asks to return something ("my running shoes arrived torn, I want my money back"). The workflow checks the facts with code, has the AI sort the reason into a category, applies the store's return rules, saves the request, replies to the customer and tells the team on Slack. **No money moves until a person approves.** The approver clicks Approve or Reject in Slack, confirms on a small page, and only then is the refund run (simulated in mock mode), checked, recorded and emailed to the customer.

Like the rest of the project it is a portfolio and learning piece: every ending must be reachable in the editor, and "code decides, AI only sorts, a human approves money" must be obvious on the canvas.

## Goals
- Spec steps 1–12: receive → extract fields → get the order → check it exists → check payment and fulfilment → get the return policy → AI classifies the reason → check eligibility rules → assign a status → store in Postgres → reply to the customer → notify the team.
- Human approval (user's choice, 2026-12-10: **Option 1**): Slack message with **Approve** / **Reject** link buttons. Each opens a small n8n page; the approver types their name (and a reason when rejecting) and confirms. Then: update the status, run the refund, verify the result, email the customer, update the database. Reject → the customer gets the explanation.
- Spec safeguards: no duplicate refunds, order and payment validated, an approval record, an LLM never decides or runs a money operation.
- Spec's 7 test cases: eligible request, ineligible request, invalid order ID, needs human review, refund approval, refund rejection, duplicate refund event.
- One `automation_logs` row per run through `SUB · Finish run`.

## Non-goals
- No real Shopify refund (`APP_MODE=mock`). The refund is **simulated**: reference `SIM-…`, `refund_status = 'simulated'`, `is_simulated = true`, and every message says "simulated". `APP_MODE=live` reaches a clear "live refunds not built yet" error ending, not a fake success.
- No partial refunds: the approver cannot change the amount (user's call, kept simple). Amount = line price × quantity of the returned product, computed by code.
- No photo uploads. No return-pickup booking. No customer website: the return form is simulated with a webhook call.
- Exchange and store-credit requests go through the same checks and approval, but no money moves: approval only records the decision and emails the customer.
- No resend of an expired approval link (documented as "later").

## Anti-goals (a failure even if it "works")
- Any refund without a recorded human approval, or two refunds for the same request.
- A refund amount that came from the AI, from the customer, or from the approver's typing.
- The AI's output changes anything other than the reason category (prompt injection through the reason text).
- A used, expired or guessed link still works; a link reveals another customer's details.
- Telling a customer an order "doesn't exist" vs "isn't yours" in a way that confirms other people's orders.
- A simulated refund presented as a real one.

## Constraints
- n8n 2.49.8, Groq `openai/gpt-oss-20b` (as in 2b and 5), Mailpit, Slack by channel ID, Postgres `ecommerce` (app user `ecommerce_app` has no DELETE).
- Already in the schema: `return_requests` (statuses, `request_reference` UNIQUE, active-request unique index on order + product, `refund_amount` by code, `refund_reference` UNIQUE, `is_simulated`) and `refund_approvals` (one per request, decision, `decided_by`, `approved_amount`). 8 seeded mock requests. Settings `return_window_days` = 30 and `refund_policy` (no auto refund).
- Orders: `orders.order_data -> 'line_items'` holds product id, sku, title, quantity, price. No delivery date exists, so the **return window counts from the order date** (user agreed, 2026-12-10).
- n8n runs only on localhost, so Slack's interactive buttons can't reach it; plain link buttons work because the approver's browser is on the same machine.
- Reuse: 2b/5 validation and save-once duplicate-guard pattern, the Groq + Structured Output Parser pattern with fallback, `SUB · Notify Slack`, `SUB · Finish run`.
- Never write a dollar sign followed by a number or `{{ }}` in SQL comments (known n8n pitfalls).

## Approaches considered
1. **Slack link buttons → small n8n page → separate decision workflow (chosen by the user, 2026-12-10).** Intake ends right after notifying; nothing waits. Each link carries a one-time token, so a double click or a forwarded old link can't refund twice. Realistic and demo-friendly.
2. **n8n "send and wait for approval".** Simpler to build, but the intake run stays paused for hours or days, and the approval record and duplicate guard are harder to control. Rejected.
3. **Approve by editing the database in DBeaver, picked up by a schedule.** Easy to build, clunky to use and demo, and no clear "who approved". Rejected.

## Design

### Workflow A · "Module 3a · Return requests" (intake)
Webhook `POST /webhook/return-requests`, **Header Auth** with its own new credential "Returns webhook secret" (`X-Returns-Secret`, `RETURNS_WEBHOOK_SECRET` in `.env`).

Body fields (all checked by code):
- `request_reference` (required, ≤200): the form's id for this request, the duplicate key.
- `customer_email` (required): the logged-in customer. Same trust rule as 2b and 5: only the store's website knows the secret, and it sends the logged-in customer's email.
- `order_number` (required, e.g. `#1001`).
- `sku` (required): which product in the order.
- `reason` (required, ≤1000): the customer's words.
- `requested_resolution` (required): `refund`, `exchange` or `store_credit`.
- `additional_info` (optional, ≤1000).

**① Receive and check**
1. **Validate request** (Code): trim, check the fields, lower-case the email. Invalid → 400 with the error list → Finish run `rejected`. No row.
2. **Duplicate check** (Postgres): `request_reference` already exists → reply with the stored status, only if the email matches the stored customer; anyone else gets a plain "already received" → `skipped`. No change.
3. **Get order** (Postgres): the order with that number **and** that customer's email, with its line items, payment and fulfilment status, total and order date. Not found (either wrong number or not this customer's) → the same reply "we couldn't find that order for your account" (404) → `rejected`. No row (`order_id` is required). The SKU not in that order → same kind of reply → `rejected`.
4. **Save request** (Postgres): insert with `eligibility_status = 'pending_verification'`. A clash on the active-request index (this product of this order already has an open request) → "a return for this item is already open" → `skipped`. This is the first duplicate-refund guard.

**② Classify and decide**
5. **Get policy** (Postgres): `return_window_days`, `refund_policy`, new `returns` setting.
6. **Classify reason** (Basic LLM Chain + Groq + Structured Output Parser): output only `category` (one of `damaged`, `incorrect_product`, `not_as_described`, `changed_mind`, `other`) and `confident` (true/false). The reason text is wrapped as untrusted data in the prompt. Retry 2×; on error continue with no category. `AI_PROVIDER=none` skips the AI.
7. **Check eligibility** (Code, the rule engine). In order, first match wins:

| Rule | Result |
|---|---|
| Payment `refunded` or `voided` | `ineligible` ("already refunded / cancelled") |
| Payment `pending` or `authorized` | `ineligible` ("not paid yet") |
| Fulfilment `unfulfilled` | `ineligible` ("not shipped yet, contact support to cancel") |
| Order older than the return window | `ineligible` ("past the 30-day window") |
| Payment `partially_refunded` or fulfilment `partial` | `needs_human_review` |
| AI failed, not confident, or category `other` | `needs_human_review` |
| Otherwise (`damaged`, `incorrect_product`, `not_as_described`, `changed_mind`) | `eligible_for_review` |

   It also computes `refund_amount` = price × quantity of that line (only for `refund`). `eligibility_notes` names the rule that decided. Item condition (worn, seal broken) can't be checked by code: the approver checks it.
8. **Save verdict** (Postgres): update the row with category, status, notes, amount. For `eligible_for_review` and `needs_human_review`: `approval_status = 'pending'` and create the approval link (below) in the same statement.

**③ Tell people**
9. **Email the customer** (Mailpit): a **code template**, not AI text, so it can never promise a refund. Personalised with name, product, order number and the outcome: "received, a team member will review it" / "not eligible, because …".
10. **Slack** (via `SUB · Notify Slack`): summary (order, product, category, rule, amount, `simulated` tag). Pending requests get **Approve** and **Reject** link buttons; ineligible ones are FYI only.
11. Reply to the webhook (201) → Finish run: `success`, or `partial` if the email or Slack failed. DB error → 500 → `error` (Slack alert).

### Approval links
- New table `refund_decision_links`: `return_request_id` (UNIQUE), `token_hash` (SHA-256 of the token, UNIQUE), `expires_at`, `used_at`, `created_at`. The raw token exists only in the Slack link; the database stores the hash.
- Token: 32 random bytes from Node's `crypto`, URL-safe. One token per request; the link adds `action=approve` or `action=reject`. Whichever is confirmed first uses the token up.
- Expiry: `returns.link_expiry_days` (default 7). Link base URL: `returns.decision_base_url` (default `http://localhost:5679`).

### Workflow B · "Module 3b · Refund decision"
**① Show the page.** Webhook `GET /webhook/refund-decision?token=…&action=…` → hash the token → look up a link that is unused, not expired, with the request still `pending`. Valid → an HTML page: customer first name, order number, product, category, the rule that decided, amount and a "simulated" banner, plus a name box (and a reason box when rejecting) and a Confirm button. Invalid / used / expired → a plain "this link is no longer valid" page (no details) → `rejected`. Showing the page changes nothing.

**② Record the decision.** Webhook `POST /webhook/refund-decision` (the form) → validate name (required, ≤100) and reason (required for reject) → **one SQL statement**: mark the link used **only if** it is still unused and not expired, insert into `refund_approvals` (UNIQUE per request), and set `approval_status`. If nothing was updated (a second click, a race) → "already decided" page → `skipped`. This is the second duplicate-refund guard. `approved_amount` = the stored `refund_amount`, never a form value.

**③ Refund (approve + `refund` only).**
- Set `refund_status = 'processing'` only if it is `not_started` (third guard).
- `APP_MODE=mock`: **Simulate refund** (Code) → reference `SIM-<request id>-<random>`. `APP_MODE=live` → error ending "live refunds not built yet".
- **Verify** (Postgres): write `refund_status = 'simulated'`, `refund_reference`, `is_simulated = true`, and read the row back to confirm. Then set `orders.payment_status` to `refunded` (all refunds ≥ order total) or `partially_refunded` (my call, so reports see the money going out). Failure → `refund_status = 'failed'` → `error` ending with a Slack alert; the customer is not told anything was refunded.

**④ Tell people.** Customer email (code template): approved + simulated refund amount and reference / approved exchange or store credit / rejected + the approver's reason. Slack: "Approved by Asha, ₹2,499 simulated refund SIM-…". Result page in the browser. Finish run `success`, or `partial` if email/Slack failed.

### Endings (both workflows, via `SUB · Finish run`)
| Ending | A · intake | B · decision |
|---|---|---|
| success | verdict saved, customer and team told | decision recorded, refund simulated, people told |
| skipped | same `request_reference`, or the item already has an open return | link already used / already decided |
| rejected | invalid input, order not found, SKU not in order | bad, used or expired link; invalid form |
| AI fallback | AI failed / unsure → `needs_human_review` (still `success`) | (no AI) |
| partial | email or Slack failed | email or Slack failed |
| error | database failure | database failure, refund failed, live mode |

### Database changes (one migration, `database/migrations/2026-12-10-module-3.sql`)
- New table `refund_decision_links` (above).
- New setting `returns`: `{"link_expiry_days": 7, "decision_base_url": "http://localhost:5679"}`.
- Fix the `return_window_days` description only if needed (it already says "order date").
- Grants for `ecommerce_app`: SELECT/INSERT/UPDATE on the new table (no DELETE).

The return-policy text in the knowledge base says "30 days of delivery". Changing it to "order date" means editing `mock-data/knowledge-documents.json` and rebuilding `support_kb` with Module 2a. `support_kb` is protected, so this is a **separate step that needs the user's approval** at that time.

### Security (first pass, from the trust boundaries)
- Entry points: the intake webhook (secret header, untrusted body), the decision webhook (public link, token is the only key), and the AI (untrusted reason text in, untrusted output).
- Controls: the secret header; parameterised SQL everywhere; customer email + order number must match together; the same "not found" reply for missing and not-yours orders; the AI output is limited to 5 categories + a yes/no and checked by code; the amount comes only from the order data; three duplicate guards (active-request index, single-use link + UNIQUE approval, `not_started → processing`); tokens are stored hashed and expire; the pages show only the first name, no email, address or phone; HTML on the page is escaped.
- **Known limitation, accepted for the demo:** anyone who has the Slack link can approve, and `decided_by` is a typed name, not a login. Adding n8n Basic Auth to the decision webhook later would make `decided_by` a real login.
- The full Trail of Bits review (differential review + static checks) runs before the module counts as done.

## Tests
- Unit tests for every Code node (validation, rule engine, amount, token, email/Slack templates, HTML escaping) through the existing harness.
- SQL tests for the migration and the three guards (including two decisions at the same time).
- End-to-end, mapped to the spec: eligible (damaged shoes), ineligible (past the window / unfulfilled), invalid order ID, needs human review (AI says `other` / AI off), refund approval (simulated), refund rejection, duplicate refund (resend the request, click the link twice).
- `manual test cases/MODULE-3-EDITOR-TESTS.md` for the user, as usual.

## Left to the builder
- Node-by-node layout, sticky notes (numbered stages), naming, code file names under `code-nodes/module-3a-…` and `module-3b-…`.
- How the GET page is served (Webhook + Respond to Webhook with HTML vs n8n Form Trigger): check the n8n 2.49 docs (Context7) and pick whichever passes the token safely.
- Exact prompts and email/Slack wording.
