# Workflow documentation

One section per workflow: 11 modules and 5 shared sub-workflows. For each one: what starts it, what it is for, its
steps in plain words, how it can end, which tables it uses and where it is tested. Test ids (OM-1, CS-3, …) point to
[`tests/test-cases.md`](../tests/test-cases.md). The script inside every Code and Postgres node is in
[`code-nodes/`](../code-nodes/README.md); the exports and their fixed ids are in [`workflows/`](../workflows/README.md).
The big picture is in [architecture.md](architecture.md).

**Endings.** Every module ends at one Code node per kind of ending, which hands `outcome` to SUB · Finish run:
`success`, `partial` (the main job is done but an email or Slack message failed), `skipped` (duplicate or nothing to
do), `rejected` (bad input) or `error` (Slack alert). Webhook modules also answer with the HTTP status shown.

**Settings shared by all modules:** Settings → Error workflow = SUB · Error Handler; timezone Asia/Kolkata;
Postgres credential "Ecommerce DB" (`ecommerce_app`); AI steps are skipped when `AI_PROVIDER=none`.

---

## Module 1 · Order Management

- **Trigger:** Shopify `orders/create` → `POST /webhook/shopify/orders-create` (signed).
- **Purpose:** save each new order once, sort it, email the customer, tell the team.
- **Steps:** Add run number → SUB · Shopify Webhook Guard (signature, duplicate check) → validate and tidy the order →
  answer Shopify 200 at once → save customer and order (a second copy of the same order is ignored) → sort by fixed
  rules (ready to fulfil, awaiting payment, needs review) → Groq writes a short personal note, which code checks (no
  digits, money, links, promises; otherwise a standard note) → build the confirmation email from the order data →
  send it (Mailpit) → Slack summary → Finish run.
- **Endings:** processed 200 (success, or partial if the email or Slack failed) · duplicate delivery 200 (503 `busy`
  while the first copy is still processing) · duplicate order 200 · invalid payload 400 · bad signature 401 · database
  failure 500 (Shopify may retry).
- **Tables:** writes `customers`, `orders`, `processed_events`, `automation_logs`.
- **Tests:** `tests/module-1/` · OM-1 to OM-5, EH-5, X-1.

## Module 2a · Build Knowledge Base

- **Trigger:** manual "Rebuild knowledge base" (after a policy text changes).
- **Purpose:** rebuild the Qdrant collection `support_kb` that support (2b) and recommendations (5) search.
- **Steps:** read policy texts (`knowledge_documents`) and active product texts (no price or stock) → one chunk per
  policy section and per product → check Ollama answers (nothing is deleted otherwise) → clear old vectors → embed with
  bge-m3 and insert → count the stored points (one per chunk) → Finish run.
- **Endings:** rebuilt (success) · failure (error, names the step that failed, e.g. "checking Ollama (nothing deleted)").
- **Tables:** reads `knowledge_documents`, `products`; writes Qdrant `support_kb`, `automation_logs`.
- **Tests:** `tests/module-2/endings-2a.test.js`, `tests/module-2/retrieval-check.js` (7/7) · CS-3.

## Module 2b · AI Customer Support

- **Trigger:** website message → `POST /webhook/support/message`, header `X-Support-Secret`.
- **Purpose:** answer common questions with real data, and hand anything else to a person.
- **Steps:** validate the message → save it once → the customer's name and last 5 turns of the same chat → Groq fills
  in a form (topic, confidence, order number, wants a person, upset, needs a business decision) → fixed rules decide:
  the assistant answers, or a person takes over → the assistant (Groq agent) answers using 3 tools: this customer's
  order (email from the workflow, never from the AI), product availability, knowledge-base search → code checks the
  reply (tool used, every number known, no refund or discount promise, no links) → save and reply. Escalation: a fixed
  holding reply to the customer and a Slack alert with the reason.
- **Endings:** answered 200 · escalated 200 (`human_requested`, `customer_upset`, `business_decision`,
  `ai_could_not_answer`, `ai_unavailable`, …) · duplicate 200 · invalid 400 · save or context failure 500.
- **Tables:** reads `customers`, `orders`, `products`; writes `support_conversations`, `automation_logs`; reads Qdrant.
- **Langfuse:** after the reply, one trace `2b support answer` per message that reached the AI stage: question,
  knowledge-base chunks read, tool results, what the customer got, ending tag. Emails and phones masked; failures ignored.
- **Tests:** `tests/module-2/`, `tests/ai-quality/` (15 fixed questions) · CS-1 to CS-6, X-1, X-2.

## Module 3a · Return Requests

- **Trigger:** website form → `POST /webhook/return-requests`, header `X-Returns-Secret`.
- **Purpose:** check a return request and send it to a person with one-time Approve / Reject links. No money moves.
- **Steps:** validate → already received? → find the order by number **and** email (someone else's order is answered
  like an unknown one) → save as `pending_verification` (one open return per order line) → Groq sorts the reason into
  1 of 5 categories and says if it is sure → code applies the rules (paid, shipped, within 30 days, AI sure) and works
  out the amount from the order → one-time link (only its SHA-256 hash stored) → save the verdict → email the customer
  and post to Slack.
- **Endings:** done 201 (`eligible_for_review`, `needs_human_review` or `ineligible` with the reason; partial if the
  email or Slack failed) · duplicate 200 · order not found 404 · invalid 400 · database failure 500.
- **Tables:** reads `orders`, `customers`, `products`, `settings`; writes `return_requests`, `refund_decision_links`,
  `automation_logs`.
- **Tests:** `tests/module-3/` · RR-1 to RR-4, X-1.

## Module 3b · Refund Decision

- **Trigger:** the Slack link → `GET /webhook/refund-decision?token=…&action=approve|reject` shows the page; `POST`
  to the same path records the decision.
- **Purpose:** let a person approve or reject a refund, once.
- **Steps:** check the token's shape → find an unused, unexpired link whose request is still pending → show the
  request → on submit: record the decision once (a reused link or a second click is refused) → for an approval, start
  the refund once and, in mock mode, record a **simulated** refund (`SIM-…` reference) and check it was saved → email
  the customer → Slack. Live mode is refused (501) until a real refund step exists.
- **Endings:** page shown 200 · decided 200 (partial if email or Slack failed) · invalid or used link 410 · invalid
  form 400 · already decided 409 · refund failed 500 · live mode 501 · database failure 500.
- **Tables:** reads and writes `return_requests`, `refund_decision_links`, `refund_approvals`, `automation_logs`.
- **Tests:** `tests/module-3/` · RR-5 to RR-7, X-1.

## Module 4a · Cart Received

- **Trigger:** Shopify `checkouts/create` → `POST /webhook/shopify/checkouts-create` (signed).
- **Purpose:** remember a cart left at checkout. No email here.
- **Steps:** Add run number → Guard → validate the checkout (totals in paise, by code) → already paid? → save the cart
  once as `pending`, first reminder due in 24 hours.
- **Endings:** saved 200 · duplicate delivery 200 (503 `busy` while the first copy is still processing) · duplicate
  checkout 200 · already completed 200 · invalid 400 · bad signature 401 · database failure 500.
- **Tables:** writes `abandoned_carts`, `processed_events`, `automation_logs`.
- **Tests:** `tests/module-4/` (4a files), `tests/e2e/busy-check.js` · AC-1, EH-5.

## Module 4b · Recovery Check

- **Trigger:** every 6 hours (Asia/Kolkata), or "Run now".
- **Purpose:** send at most 2 reminder emails per abandoned cart, only to customers who agreed to marketing.
- **Steps:** close finished carts (`recovered` when the customer ordered, `exhausted` after 3 days, `cancelled` with no
  consent or email) → find due carts (at most 50) → for each: claim the reminder once (cart + number) → Groq writes a
  one- or two-sentence opening, which code checks (otherwise a fixed template) → build the email from the stored cart →
  send (3 tries, 5 s apart) → record the result and set the next reminder.
- **Endings:** run done (success; partial if an email failed or the AI opening was replaced; emails masked in
  errors) · database failure (error).
- **Tables:** reads and writes `abandoned_carts`, `abandoned_cart_messages`; reads `orders`; writes `automation_logs`.
- **Tests:** `tests/module-4/` (4b files) · AC-2 to AC-4.

## Module 5 · Product Recommendations

- **Trigger:** website request → `POST /webhook/product-recommendations`, header `X-Recommend-Secret`.
- **Purpose:** suggest up to 3 real, in-stock products within the customer's budget.
- **Steps:** validate → save once → past purchases and categories → Groq fills in a preferences form, cleaned by code
  (the form's own fields win) → SQL finds candidates (active, in stock, not owned, in budget plus at most a 10%
  near-miss) → rank by meaning (bge-m3 + Qdrant; falls back to database order if ranking fails) → Groq picks up to 3 of
  the top 5, seeing **no prices or stock** → code drops unknown, duplicate or over-budget picks → reply with prices,
  stock and links from SQL.
- **Endings:** answered 200 (partial for fallback or degraded ranking) · no match 200 (names the cheapest option) ·
  duplicate 200 · invalid 400 · save or lookup failure 500.
- **Tables:** reads `products`, `orders`, `customers`, `settings`; writes `recommendation_requests`, `automation_logs`.
- **Tests:** `tests/module-5/` · PR-1 to PR-5.

## Module 6a · Inventory Update

- **Trigger:** Shopify `inventory_levels/update` → `POST /webhook/shopify/inventory-levels-update` (signed).
- **Purpose:** keep stock levels current and alert the team when a product's status changes.
- **Steps:** Add run number → Guard → validate → answer 200 → save the new quantity and an `inventory_logs` row →
  alert only when the status changes (low, out of stock, back in stock) → Slack.
- **Endings:** processed (success, or partial if Slack failed) · duplicate delivery 200 (503 `busy` while processing) ·
  unknown product 200 · invalid 400 · bad signature 401 · database failure 500.
- **Tables:** reads and writes `products`, `inventory_logs`; writes `processed_events`, `automation_logs`.
- **Tests:** `tests/module-6a/` · IN-1 to IN-4.

## Module 6b · Daily Inventory Report

- **Trigger:** every day at 09:00 (Asia/Kolkata), or "Run now".
- **Purpose:** a daily stock summary for the team.
- **Steps:** every number from one SQL snapshot (status counts, out / low / watch lists, 24-hour changes, 7-day sales
  pace) → Groq writes 2 to 4 sentences, words only, checked by code (otherwise a code-written summary) → Slack report.
- **Endings:** report sent (success, or partial if Slack failed) · database failure (error).
- **Tables:** reads `products`, `inventory_logs`, `orders`; writes `automation_logs`.
- **Tests:** `tests/module-6b/`.

## Module 7 · Business Report

- **Trigger:** every day at 09:15 (yesterday) and every Monday at 09:30 (last Monday to Sunday), Asia/Kolkata; or
  "Run now" (`REPORT_DATE` and `REPORT_TYPE` to pick a period).
- **Purpose:** the owner's daily and weekly report: sales, orders, returns, refunds, carts, support, stock.
- **Steps:** set the period and the one before it (India time) → every metric from one SQL query → up / down / same for
  each → Groq writes 2 to 4 sentences, checked by code (no numbers, no wrong-direction trends, out-of-stock products
  named; otherwise a plain summary) → save the report once per type and period → email the owner (every value
  escaped) → Slack ping.
- **Endings:** report sent (success, or partial if email or Slack failed) · already sent (skipped) · database failure
  (error).
- **Tables:** reads `orders`, `return_requests`, `abandoned_carts`, `support_conversations`, `products`, `settings`;
  writes `reports`, `automation_logs`.
- **Tests:** `tests/module-7/` · RP-1 to RP-4, X-1 (its metrics query, read-only).

---

## SUB · Shopify Webhook Guard

- **Called by:** Modules 1, 4a, 6a (after their "Add run number" node).
- **Steps:** recompute the HMAC-SHA256 signature from the raw body and compare it in constant time → claim the
  delivery id in `processed_events`, labelled with the caller's run number → one verdict.
- **Answers:** `process` · `duplicate` (200 for a finished ticket; 503 "busy" for one still `processing`, whose clock
  is not moved) · `rejected` (bad signature, nothing stored). A `failed` ticket is let through again so Shopify's
  retry works.
- **Tests:** `tests/sub-workflows/` (`guard-*.test.js`) · OM-2, IN-4, EH-5.

## SUB · Finish run

- **Called by:** every module except 2b (which calls the two helpers below directly).
- **Steps:** a Switch on `outcome` → for `error` (or an unknown value), alert Slack first (first line of the error
  only, at most 200 characters, no customer data) → log through SUB · Log Automation Event (continue on error, so a
  failed log never fails the module's run) → return `{ logged, alerted }`.
- **Tests:** `tests/sub-workflows/finish-run*.test.js` and every module's `endings` tests.

## SUB · Log Automation Event

- **Steps:** write one `automation_logs` row and mark the Shopify delivery `completed` or `failed`.
- **Tests:** covered through `tests/sub-workflows/finish-run.test.js`, the modules' endings tests and the end-to-end
  runs in `tests/test-results.md` (every run's log row is checked there).

## SUB · Notify Slack

- **Steps:** post the text to the Slack channel and report `slack_ok` / `slack_error` to the caller (so a Slack
  failure makes a run `partial`, never a crash).
- **Tests:** covered through each module's endings and the end-to-end runs in `tests/test-results.md`.

## SUB · Error Handler

- **Starts from:** (1) the Error Trigger, when any module's **automatic** run crashes (manual editor runs never come
  here); (2) a schedule every 20 minutes.
- **Crash path:** describe the crash (module, run number, failed node, error with emails masked) → one `failed` log row
  and release the Shopify ticket labelled with **that** run's number (`processing` → `failed`, so Shopify's retry is
  processed) → Slack alert, sent even if the log write failed.
- **Sweep path:** release Shopify tickets stuck in `processing` for over 20 minutes; log and alert only when something
  was released.
- **Tables:** writes `automation_logs`, `processed_events`.
- **Tests:** `tests/sub-workflows/error-handler*.test.js`, `guard-run-number.test.js` · EH-1 to EH-4.
