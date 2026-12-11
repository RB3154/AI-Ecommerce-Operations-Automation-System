# Code-node scripts

Every Code node, SQL query and AI prompt used in the n8n workflows, one file per node.
Each folder is one workflow. Files are numbered in the order the nodes run, so a folder reads top to bottom like the workflow.

To use a file: open the matching node in n8n, select all of its code, and paste in the file's contents.

## module-1-order-management/ (workflow: "Module 1 · Order Management")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-and-normalise-order.js` | Validate & normalise order | Code | Checks the order and turns it into one clean `order` object; lists errors and warnings |
| `02-save-customer-and-order.sql` | Save customer + order | Postgres | Finds or creates the customer, inserts the order once (duplicates are ignored) |
| `03-classify-order.js` | Classify order | Code | Fixed rules: ready to fulfil / awaiting payment / needs review; whether to email the customer |
| `04-ai-note-prompts.md` | AI (Groq): write personal note | Basic LLM Chain | The prompt and system message for Groq's personal note |
| `05-check-ai-note.js` | Check AI note (or fallback) | Code | Rejects an unsafe AI note (digits, money, links, promises) and uses a standard one instead |
| `06-build-confirmation-email.js` | Build confirmation email | Code | Builds the email subject, HTML and text from the order data (never from the AI) |
| `07-prepare-slack-message.js` | Prepare Slack message | Code | Builds the team's Slack summary, including whether the email was sent |

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**, keeping the webhook-guard fields (`event_row_id`, `event_status`). Each one except `processed` also outputs the reply (`status_code`, `body`) for the shared **Reply** node. Tests: `node --test tests/module-1/*.test.js`.

| File | n8n node | Runs after | outcome | Reply | Delivery marked |
|---|---|---|---|---|---|
| `duplicate-webhook.js` | Ending: duplicate webhook | Route by verdict (duplicate) | skipped | 200 (503 `busy` while the first copy is still processing, so Shopify retries) | unchanged |
| `rejected.js` | Ending: rejected | Route by verdict (rejected) | rejected | 401 | not recorded |
| `invalid-payload.js` | Ending: invalid payload | Payload valid? (false) | rejected | 400 | failed |
| `db-failure.js` | Ending: DB failure | Save customer + order (error output) | error (+ Slack alert) | 500 | failed (Shopify's retry is let through) |
| `duplicate-order.js` | Ending: duplicate order | New order? (false) | skipped | 200 | completed |
| `processed.js` | Ending: processed | Slack: new order | success / partial (email or Slack failed) | already sent by Respond 200 Accepted | completed (a retry must not send a second email) |

## module-2a-build-knowledge-base/ (workflow: "Module 2a · Build Knowledge Base")

Starts from **Rebuild knowledge base** (Manual Trigger). It rebuilds the Qdrant collection `support_kb` (bge-m3, 1024 dimensions, Cosine) that Module 2b's assistant searches. Price and stock are never stored there; 2b reads them live from Postgres.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-get-knowledge-sources.sql` | Get knowledge sources | Postgres | One row per source: policies from `knowledge_documents`, plus active product texts (no price or stock) |
| `02-build-chunks.js` | Build chunks | Code | One chunk per policy section and one per product, each with `source_type`, `slug`, `product_id`, `title` and `chunk_id` |

Configured in the workflow itself (no file): **Check Ollama ready** (guard 1: Ollama must answer before anything is deleted), **Clear old vectors**, **Insert into Qdrant** (with Embeddings Ollama bge-m3 and the chunk loader), **Count stored points** and **All chunks stored?** (guard 2: one point per chunk).

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**. There are no reply fields (a manual run) and no delivery to mark. Tests: `node --test tests/module-2/endings-2a.test.js`.

| File | n8n node | Runs after | outcome |
|---|---|---|---|
| `rebuilt.js` | Ending: rebuilt | All chunks stored? (true) | success (chunk counts come from Build chunks) |
| `failure.js` | Ending: failure | The error output of any of the 5 steps, or All chunks stored? (false) | error (+ Slack alert): names the step, e.g. "checking Ollama (nothing deleted)" or "verifying storage" |

## module-2b-ai-customer-support/ (workflow: "Module 2b · AI Customer Support")

Starts from **Support message received** (Webhook `POST /webhook/support/message`, header `X-Support-Secret`). Tests are in `tests/module-2/` (`node --test "tests/module-2/*.test.js"`); `tests/module-2/send_support.py` sends a test message.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-message.js` | Validate message | Code | Checks the message (id, email, text, length) and builds one clean `msg` object |
| `02-save-message.sql` | Save message | Postgres | Saves the message once; returns `is_new = false` for a repeated message id, unless it's stuck at `received` for over 5 minutes (then it runs again) |
| `03-get-customer-context.sql` | Get customer context | Postgres | Customer name and the last 5 turns of the same chat, same customer only |
| `04-classify-prompts.md` | Classify message | Basic LLM Chain | Prompt, system message and JSON schema: the AI fills in a form (intent, confidence, order number, wants a person, upset, needs a business decision) |
| `05-decide-route.js` | Decide route | Code | Fixed rules on the form: the assistant answers, or a person takes over (and why) |
| `06-agent-prompts.md` | Answer with tools + its 3 tools | AI Agent | Prompt, system message, tool descriptions and tool parameters |
| `07-tool-order-status.sql` | get_order_status | Postgres Tool | One order of THIS customer (email from the workflow, never the AI): status, total, `placed_on`, items |
| `08-tool-product-availability.sql` | get_product_availability | Postgres Tool | Up to 3 products by name: price and stock status, never exact counts |
| `09-check-reply.js` | Check reply | Code | Decides whether the AI's reply may be sent: tool used, every number known, no refund/discount promise, no links, length, approved knowledge |
| `10-escalation.js` | Escalation | Code | The fixed holding reply for the customer and the Slack alert for the team |
| `11-update-conversation.sql` | Update conversation (answered / escalated) | Postgres | Saves the status, intent, reply, escalation reason and context |
| `12-langfuse-record.js` | Build Langfuse record | Code | After the reply: one Langfuse trace with the question, the chunks read, the tools used and what the customer got (emails and phones masked); the next node "Send to Langfuse" posts it |

Not in a file: **search_knowledge_base** (Qdrant Vector Store as a tool, `support_kb`, top 4, with **Embeddings Ollama (bge-m3)**; its description is in `06-agent-prompts.md`), **Message valid?**, **Message is new?**, **AI turned on?**, **Assistant can answer?**, **Reply OK?** (If), **Reply** and **Respond 200 (a person will reply)** (Respond to Webhook), **Finish run** (calls SUB · Finish run), **Slack text** (Edit Fields) and the Execute Sub-workflow nodes.

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**, plus the reply (`status_code`, `body`) for the shared **Reply** node. Escalated has no reply fields, because its holding reply was already sent.

| File | n8n node | Runs after | outcome | Reply |
|---|---|---|---|---|
| `invalid.js` | Ending: invalid | Message valid? (false) | rejected | 400 |
| `db-failure.js` | Ending: save failed | Save message (error output) | error (+ Slack alert) | 500 |
| `duplicate.js` | Ending: duplicate | Message is new? (false) | skipped | 200 |
| `context-failure.js` | Ending: context failed | Get customer context (error output) | error (+ Slack alert) | 500 |
| `answered.js` | Ending: answered | Update conversation (answered), both outputs | success, or error if not saved | 200 |
| `escalated.js` | Ending: escalated | Slack: needs a person | success / partial (Slack failed) / error (not saved) | already sent |

## module-3a-return-requests/ (workflow: "Module 3a · Return requests")

Starts from **Return request received** (Webhook `POST /webhook/return-requests`, header `X-Returns-Secret`). It checks a customer's return request, has the AI sort the reason, applies the return rules, saves it, emails the customer and posts to Slack with one-time **Approve / Reject** links. **No money moves here.** Tests are in `tests/module-3/` (`node --test tests/module-3/*.test.js`); `tests/module-3/send_return.py send …` sends a test request. The migration for an existing database is `database/migrations/2026-12-10-module-3.sql`.

Who decides what:
- **Code** checks the order (number **and** email must match), the payment, the delivery and the 30-day window, and works out the amount from the order.
- **The AI** only sorts the reason into one of 5 categories and says whether it is sure. Anything unclear goes to a person.
- **A person** approves or rejects every request that isn't plainly ineligible (Module 3b).

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-request.js` | Validate request | Code | Checks the fields (reference, email, order number, SKU, reason, refund / exchange / store credit) and builds one clean `req` object |
| `02-check-duplicate.sql` | Check duplicate | Postgres | Was this reference already sent? The stored statuses go back only to the same customer |
| `03-get-order.sql` | Get order | Postgres | The order for this number **and** this email, the returned line, the first name and the return settings. No row = not found (same answer for "not yours") |
| `04-save-request.sql` | Save request | Postgres | Saves the request as `pending_verification`; reports `new`, `duplicate` or `open_return` (guard 1: one open return per order line) |
| `05-classify-prompts.md` | Classify reason | Basic LLM Chain | Prompt, system message and JSON schema: the AI picks 1 of 5 categories and says if it is sure. It sees only the reason text |
| `06-check-eligibility.js` | Check eligibility | Code | The rule engine (paid? shipped? within 30 days? partial order? AI sure?) and the amount (price × quantity from the order) |
| `07-make-approval-link.js` | Make approval link | Code | A one-time token (32 random bytes), its SHA-256, the expiry and the Approve / Reject URLs |
| `08-save-verdict.sql` | Save verdict | Postgres | Saves the category, status, notes and amount; stores the link (hash only) in the same statement |
| `09-build-messages.js` | Build messages | Code | Customer email, Slack text and webhook reply, from fixed wording (never promises a refund) |

Not in a file: **Request valid?**, **Already received?**, **Order found?**, **Saved as new?**, **AI turned on?** (If); the **Groq Chat Model** and **Reason category** (output parser) sub-nodes; **Send customer email** (Mailpit SMTP, continue on error); **Slack text** (Set) and **Slack: return request** (calls SUB · Notify Slack); **Reply** (Respond to Webhook); **Finish run**.

`endings/`:

| File | n8n node | Runs after | outcome | Reply |
|---|---|---|---|---|
| `invalid.js` | Ending: invalid | Request valid? (false) | rejected | 400 |
| `duplicate.js` | Ending: duplicate | Already received? (true) or Saved as new? (false) | skipped | 200 (`duplicate` or `already_open`) |
| `not-found.js` | Ending: not found | Order found? (false) | rejected | 404 |
| `db-failure.js` | Ending: DB failure | error output of Check duplicate / Get order / Save request / Save verdict | error (+ Slack alert) | 500 |
| `done.js` | Ending: done | Slack: return request | success; partial if the email or Slack failed; error if the verdict wasn't saved | 201 |

## module-3b-refund-decision/ (workflow: "Module 3b · Refund decision")

The page behind the Slack links. **Decision page requested** (Webhook `GET /webhook/refund-decision?token=…&action=approve|reject`) shows the request; **Decision submitted** (`POST` to the same path) records the decision. No header secret: the one-time token is the key, and only its hash is stored. Pages are HTML (n8n serves them in a browser sandbox, so the form posts to the full URL).

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-check-link.js` | Check link | Code | Checks the token's shape and the action before any SQL; hashes the token |
| `02-find-link.sql` | Find link | Postgres | An unused, unexpired link whose request is still pending → the page summary, including the customer's own words (security review M1) |
| `03-build-page.js` | Build page | Code | The confirm page (customer's words before the AI's guess, amount, "Simulated" banner, name and reason form) or "This link is no longer valid." Everything escaped |
| `04-validate-decision.js` | Validate decision | Code | Checks the submitted form (name; reason required when rejecting); hashes the token. There is no amount field |
| `05-record-decision.sql` | Record decision | Postgres | Guard 2, one statement: uses the link up (only if unused and unexpired), records the approval (amount copied from the request) and the status |
| `06-start-refund.sql` | Start refund | Postgres | Guard 3: `not_started → processing`, once, only for an approved refund |
| `07-simulate-refund.js` | Simulate refund | Code | Mock mode only: the reference `SIM-<id>-<8 hex>`. No money moves |
| `08-save-refund-result.sql` | Save refund result / Mark refund failed | Postgres | Saves the refund status and reference, sets the order to `refunded` / `partially_refunded`, and reads the row back |
| `09-build-messages.js` | Build messages | Code | Verifies the refund (the read-back reference must match), then the email, Slack text and result page |

Not in a file: **Link format ok?**, **Page valid?**, **Form ok?**, **Recorded?**, **Refund needed?**, **Live mode?** (refuses `APP_MODE` other than `mock`), **Started?**, **Verified?** (If); **Send customer email**, **Slack text**, **Slack: decision**; **Respond** (Respond to Webhook, `text/html`); **Finish run**.

`endings/`:

| File | n8n node | Runs after | outcome | Response |
|---|---|---|---|---|
| `page-shown.js` | Ending: page shown | Page valid? (true) | success (`refund/page`) | 200 |
| `invalid-link.js` | Ending: invalid link | Page valid? (false) | rejected (`refund/page`) | 410 |
| `invalid-form.js` | Ending: invalid form | Form ok? (false) | rejected | 400 |
| `already-decided.js` | Ending: already decided | Recorded? (false) or Started? (false) | skipped | 409 |
| `decided.js` | Ending: decided | Slack: decision | success; partial if the email or Slack failed | 200 |
| `refund-failed.js` | Ending: refund failed | Mark refund failed (after Start refund / Save refund result errors or Verified? false) | error (+ Slack alert) | 500 |
| `live-mode.js` | Ending: live mode | Live mode? (true) | error (+ Slack alert) | 501 |
| `db-failure.js` | Ending: DB failure | error output of Find link / Record decision | error (+ Slack alert) | 500 |

## module-4a-cart-received/ (workflow: "Module 4a · Cart received")

Starts from **Webhook** (`POST /webhook/shopify/checkouts-create`), Shopify's `checkouts/create` event, checked by **SUB · Shopify Webhook Guard** (signature + duplicate webhook). It saves the left cart in `abandoned_carts` as `pending`. **No email is sent here**; Module 4b does that later. Tests are in `tests/module-4/` (`node --test --test-concurrency=1 tests/module-4/*.test.js`). The migration for an existing database is `database/migrations/2026-12-10-module-4.sql`.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-checkout.js` | Validate checkout | Code | Checks the checkout (id, email, line items, prices, currency, time) and builds one clean `checkout` object. Totals are added in paise (code, never the AI). Keeps `buyer_accepts_marketing`. The first name is kept only if it looks like a name (security fix M1); a checkout id or total too big for the database is invalid (L2) |
| `02-save-cart.sql` | Save cart | Postgres | Saves the cart once (`ON CONFLICT (checkout_id) DO NOTHING`); reports `new` or `duplicate` and whether the email belongs to a known customer |

Not in a file: **Route by verdict** (Switch on the guard's answer), **Checkout valid?**, **Already paid?** (a checkout that already has `completed_at`), **Saved as new?** (If); **Reply** (Respond to Webhook); **Finish run**.

`endings/`:

| File | n8n node | Runs after | outcome | Reply |
|---|---|---|---|---|
| `saved.js` | Ending: saved | Saved as new? (true) | success | 200 `saved` |
| `duplicate-webhook.js` | Ending: duplicate webhook | Route by verdict (guard says duplicate) | skipped | 200 `duplicate` (503 `busy` while the first copy is still processing) |
| `duplicate-checkout.js` | Ending: duplicate checkout | Saved as new? (false) | skipped | 200 `duplicate` |
| `already-completed.js` | Ending: already completed | Already paid? (true) | skipped | 200 `already_completed` |
| `invalid-checkout.js` | Ending: invalid checkout | Checkout valid? (false) | rejected | 400 `invalid` |
| `rejected.js` | Ending: rejected | Route by verdict (bad signature) | rejected | 401 |
| `db-failure.js` | Ending: DB failure | error output of Save cart | error (+ Slack alert) | 500 |

## module-4b-recovery-check/ (workflow: "Module 4b · Recovery check")

Starts from **Every 6 hours** (Schedule, Asia/Kolkata) or **Run now** (manual). First it closes finished carts, then it sends each due cart its reminder: reminder 1 a day after the cart was left, reminder 2 a day after reminder 1, at most 2. Only carts whose customer agreed to marketing get emails. Emails go to Mailpit in mock mode.

Who decides what:
- **Code and SQL** decide who gets a reminder and when, which reminder it is, the items, prices, total and link (all from the stored cart).
- **The AI** writes only a one- or two-sentence friendly opening. Code checks it (no digits, prices, links, emails, %, pushy words); if it fails, a fixed template is used.
- A failed email is tried **3 times, 5 s apart**. It still counts as that reminder; the cart is never marked failed and gets its next reminder at the normal time.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-close-finished-carts.sql` | Close finished carts | Postgres | `recovered` (a matching or later order), then `exhausted` (older than 3 days; after 2 reminders a cart is simply no longer due), then `cancelled` (no consent / no email); returns the 4 counts |
| `02-find-due-carts.sql` | Find due carts | Postgres | The due carts, oldest first, at most `max_carts_per_run` (50); for reminder 2 also the opening used in reminder 1, so it isn't repeated |
| `03-claim-reminder.sql` | Claim reminder | Postgres | Claims this reminder once (`abandoned_cart_messages`, unique cart + reminder number), so a cart is never emailed twice for the same reminder |
| `04-opening-prompts.md` | Write opening | Basic LLM Chain | Prompt, system message and JSON schema `{opening}`. The AI sees only the first name, the product names and the reminder number |
| `05-check-opening.js` | Check opening | Code | The safety rules for the AI's opening; otherwise the template for that reminder. Records `writer` (ai / template) and the AI result (ok / rejected / failed / off) |
| `06-build-email.js` | Build email | Code | Subject and plain-text email: opening, items with ₹ prices, total and the checkout link, all from the cart |
| `07-record-result.sql` | Record result | Postgres | Marks the message `sent` / `failed`, counts the reminder, sets the next one (24 h later, or none after 2) |
| `08-cart-result.js` | Cart result | Code | A short summary per cart for the final ending (no names or email text) |

Not in a file: **Any due?**, **Claimed?**, **AI turned on?** (If); **Loop over carts** (Loop Over Items, one cart at a time); **Groq Chat Model** and **Opening** (output parser) sub-nodes; **Join cart + AI** (Merge); **Send email** (Mailpit SMTP, 3 tries 5 s apart, continue on error); **Finish run**.

`endings/`:

| File | n8n node | Runs after | outcome |
|---|---|---|---|
| `run-done.js` | Ending: run done | Loop over carts (done) or Any due? (false) | success; partial if an email failed or the AI opening was replaced; error if a claim or record step failed (+ Slack alert). Email addresses in errors are masked (security fix L1) |
| `db-failure.js` | Ending: DB failure | error output of Close finished carts / Find due carts | error (+ Slack alert) |

## module-5-product-recommendations/ (workflow: "Module 5 · Product Recommendations")

Starts from **Recommendation request received** (Webhook `POST /webhook/product-recommendations`, header `X-Recommend-Secret`). It answers with up to 3 real products for what the customer asked. Tests are in `tests/module-5/` (`node --test tests/module-5/*.test.js`); `tests/module-5/send_recommend.py` sends a test request. The migration for an existing database is `database/migrations/2026-12-09-module-5.sql`.

Two guardrails surround the AI:
- **Before it (SQL):** only active, in-stock products the customer doesn't own, in the right category and budget, are allowed.
- **After it (code):** Check picks throws out made-up or extra picks and bad reasons.

Prices, stock and links always come from SQL.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-request.js` | Validate request | Code | Checks the request (id, session, optional email, message, optional category and budget) and builds one clean `req` object |
| `02-save-request.sql` | Save request | Postgres | Saves the request once. A repeated id returns `is_new = false`, plus the stored reply, but only for the same session and customer |
| `03-get-customer-context.sql` | Get customer context | Postgres | The customer's past purchases (not refunded or voided) and the store's categories |
| `04-extract-prompts.md` | Extract preferences | Basic LLM Chain | Prompt, system message and JSON schema: the AI fills in a form (category, budget, features, use, unsupported request) |
| `05-clean-preferences.js` | Clean preferences | Code | Keeps only real categories, and only a budget the customer actually wrote. Form fields win over the AI |
| `06-find-products.sql` | Find matching products | Postgres | Guardrail 1: candidates within the budget (+ near-miss % from `settings`), in stock, active, not owned. Also the cheapest product and out-of-stock matches |
| `07-no-match.js` | Build no-match reply | Code | The "nothing found" reply from database facts only. The AI's words are never repeated (security review F1) |
| `08-pick-top.js` | Pick top 5 | Code | Orders the candidates by meaning (the Qdrant score), or by database order if ranking failed, and labels the top 5 A–E |
| `09-compare-prompts.md` | Compare products | Basic LLM Chain | Prompt, system message and JSON schema: the AI picks up to 3 of A–E with a reason. It sees **no prices or stock** |
| `10-check-picks.js` | Check picks | Code | Guardrail 2: drops unknown or duplicate picks, caps over-budget picks, and replaces reasons with numbers, markup, promises or past-purchase names. Falls back if nothing valid is left |
| `11-build-reply.js` | Build reply | Code | The reply: titles, prices, stock, links and the "₹X over your budget" label, all from SQL |
| `12-update-request.sql` | Update request (answered / no match) | Postgres | Saves the status, preferences, candidates, picks, reply and problems on the request row |

Not in a file: **Request valid?**, **Request is new?**, **AI turned on?**, **AI turned on? (compare)**, **Any matches?** (If); **Embed message** (HTTP to Ollama `bge-m3`) and **Rank by meaning** (HTTP, read-only query on Qdrant `support_kb` product cards), both set to continue on error so ranking becomes "degraded" instead of failing; the two **Groq Chat Model** and output parser nodes; **Reply** (Respond to Webhook); **Finish run** (calls SUB · Finish run).

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**, plus the reply (`status_code`, `body`) for the shared **Reply** node.

| File | n8n node | Runs after | outcome | Reply |
|---|---|---|---|---|
| `invalid.js` | Ending: invalid | Request valid? (false) | rejected | 400 |
| `save-failed.js` | Ending: save failed | Save request (error output) | error (+ Slack alert) | 500 |
| `duplicate.js` | Ending: duplicate | Request is new? (false) | skipped | 200 |
| `lookup-failed.js` | Ending: lookup failed | Get customer context / Find matching products (error output) | error (+ Slack alert) | 500 |
| `no-match.js` | Ending: no match | Update request (no match), both outputs | success, or error if not saved | 200 |
| `answered.js` | Ending: answered | Update request (answered), both outputs | success; partial for fallback or degraded ranking; error if not saved | 200 |

## module-6a-inventory-update/ (workflow: "Module 6a · Inventory Update")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-validate-inventory-update.js` | Validate inventory update | Code | Checks the `inventory_levels/update` body (item ID, new stock level) before anything is stored |
| `02-save-stock-level.sql` | Save stock level | Postgres | Finds the product, saves the new quantity, writes an `inventory_logs` row, returns old and new status |
| `03-decide-alert.js` | Decide alert | Code | Alerts only when the status changes (low / out / back in stock) and writes the Slack text |

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**, keeping the webhook-guard fields (`event_row_id`, `event_status`), so the delivery is still marked completed or failed. Each one except `processed` also outputs the reply (`status_code`, `body`) for the shared **Reply** node. Tests: `node --test tests/module-6a/*.test.js`.

| File | n8n node | Runs after | outcome | Reply | Delivery marked |
|---|---|---|---|---|---|
| `duplicate-webhook.js` | Ending: duplicate webhook | Route by verdict (duplicate) | skipped | 200 (503 `busy` while the first copy is still processing, so Shopify retries) | unchanged |
| `rejected.js` | Ending: rejected | Route by verdict (rejected) | rejected | 401 | not recorded |
| `invalid-payload.js` | Ending: invalid payload | Payload valid? (false) | rejected | 400 | failed |
| `db-failure.js` | Ending: DB failure | Save stock level (error output) | error (+ Slack alert) | 500 | failed (Shopify's retry is let through) |
| `unknown-product.js` | Ending: unknown product | Product found? (false) | rejected | 200 | completed |
| `processed.js` | Ending: processed | Slack: inventory alert, or Alert needed? (false) | success / partial (Slack failed) | already sent by Respond 200 Accepted | completed |

## module-6b-daily-inventory-report/ (workflow: "Module 6b · Daily Inventory Report")

Starts from **Every day at 09:00** (Schedule Trigger) or **Run now (manual test)** (Manual Trigger, used for testing).

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-get-inventory-snapshot.sql` | Get inventory snapshot | Postgres | Every number in the report: status counts, out/low/watch lists, 24-hour changes, 7-day sales pace |
| `02-build-report-facts.js` | Build report facts | Code | Tidies the SQL result and writes the facts the AI may read |
| `03-ai-summary-prompts.md` | AI (Groq): write summary | Basic LLM Chain | Prompt and system message: 2 to 4 sentences, words only |
| `04-check-ai-summary.js` | Check AI summary (or fallback) | Code | Rejects AI text with digits, money, links or markup and uses a code-written summary instead |
| `05-build-slack-report.js` | Build Slack report | Code | Builds the daily report from the SQL numbers plus the checked summary |

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**. There are no reply fields (6b runs on a schedule) and no delivery to mark. Tests: `node --test tests/module-6b/*.test.js`.

| File | n8n node | Runs after | outcome |
|---|---|---|---|
| `report-sent.js` | Ending: report sent | Slack: daily report | success / partial (Slack failed) |
| `db-failure.js` | Ending: DB failure | Error output of Get inventory snapshot | error (+ Slack alert) |

## module-7-business-report/ (workflow: "Module 7 · Business Report")

Starts from **Every day at 09:15** (daily report on yesterday), **Every Monday at 09:30** (weekly report on last Monday to Sunday) or **Run now (manual test)**. Tests are in `tests/module-7/` (`node --test "tests/module-7/*.test.js"` and `bash tests/module-7/run-sql-test.sh …`).

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-set-report-period.js` | Set report period | Code | Daily or weekly, and the period plus the one before it, in India time |
| `02-get-business-metrics.sql` | Get business metrics | Postgres | Every number in the report, for this period and the previous one, plus stock, incomplete records, store and owner email |
| `03-build-report-facts.js` | Build report facts | Code | Up / down / same / new for each metric, and the facts the AI may read |
| `04-ai-summary-prompts.md` | AI (Groq): write summary | Basic LLM Chain | Prompt and system message: 2 to 4 sentences, words only, trends in the right direction |
| `05-check-ai-summary.js` | Check AI summary (or fallback) | Code | Rejects AI text with numbers, money, a missing out-of-stock product or a trend in the wrong direction; writes a plain summary instead |
| `06-save-report.sql` | Save report | Postgres | Saves the report before sending; returns `is_new = false` when the period was already reported |
| `07-build-email.js` | Build email | Code | The owner's email (HTML + text, every value escaped) and the one-line Slack ping |

Not in a file: **AI turned on?** (If), **Report is new?** (If on `is_new`), **Send report email** (Send Email, Mailpit SMTP), **Slack ping message** (Edit Fields: `text` = the ping), the Execute Sub-workflow nodes.

Never write a dollar sign followed by a number inside these SQL comments: n8n fills in query parameters everywhere, comments included.

`endings/`: one Code node per way a run ends. Each outputs `outcome` and the log fields for **SUB · Finish run**. There are no reply fields (scheduled or manual runs) and no delivery to mark. Tests: `node --test tests/module-7/endings.test.js`.

| File | n8n node | Runs after | outcome |
|---|---|---|---|
| `report-sent.js` | Ending: report sent | Slack: report ping | success / partial (email or Slack failed) |
| `already-sent.js` | Ending: already sent | The false output of Report is new? | skipped (logged `skipped_duplicate`) |
| `db-failure.js` | Ending: DB failure | Error output of Get business metrics or Save report | error (+ Slack alert) |

## sub-shopify-webhook-guard/ (workflow: "SUB · Shopify Webhook Guard")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `00-caller-add-run-number.js` | Add run number (in the **callers**: Modules 1, 4a, 6a, between Webhook and the Guard) | Code | Adds the calling run's n8n execution id (`caller_execution_id`), keeping the raw-body binary. The Guard runs as a sub-workflow with its own id, so the caller passes its own (Phase 5) |
| `01-verify-shopify-signature.js` | Verify Shopify signature | Code | Recomputes Shopify's HMAC signature from the raw body and compares it; passes `caller_execution_id` on |
| `02-claim-webhook-id.sql` | Claim webhook ID (idempotency) | Postgres | Records the delivery ID in `processed_events` and reports whether it was seen before. Labels the ticket with the caller's run number (`execution_reference`); a retry of a `failed` ticket takes the new run's number, a duplicate keeps the original |
| `03-decide-verdict.js` | Decide verdict | Code | One answer for the caller: `process`, `duplicate` or `rejected`. A duplicate of a finished ticket gets `http_status` 200; of a ticket still `processing`, 503 ("busy, retry later"), so Shopify keeps retrying if that first run died (Phase 5 final review). Copies of a processing ticket don't move `last_received_at`, so the 20-minute sweep isn't pushed back |

## sub-log-automation-event/ (workflow: "SUB · Log Automation Event")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-write-log-and-close-event.sql` | Write log + close event | Postgres | Writes one row to `automation_logs` and marks the delivery completed or failed |

## sub-notify-slack/ (workflow: "SUB · Notify Slack")

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-report-result.js` | Report result | Code | Turns Slack's reply into `slack_ok` / `slack_error` for the caller |

## sub-finish-run/ (workflow: "SUB · Finish run")

The paperwork at the end of every module run. A module sends one item: `outcome` (`success`, `skipped`, `partial`, `rejected` or `error`) plus its log fields. The **Kind of ending** Switch routes on `outcome`. For `error` (or an unknown value), the Slack alert is sent first, because the log may fail when the database is down. Then every path is logged through SUB · Log Automation Event.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-prepare.js` | Prepare | Code | Maps `outcome` to `execution_status`, keeps only the log fields, and writes the alert text for errors (first line of the error only, 200 characters at most, no customer or query text) |
| `02-log-entry.js` | Log entry | Code | Takes the log fields from Prepare again (after the alert, the item is Slack's answer) |
| `03-result.js` | Result | Code | Returns `{ logged, alerted }` to the calling module |

Nodes not in files: **Kind of ending** (Switch: 5 outputs plus `unknown`), **Alert on Slack** (calls SUB · Notify Slack), and **Log** (calls SUB · Log Automation Event, set to continue on error so a failed log never fails the module's run).

## sub-error-handler/ (workflow: "SUB · Error Handler", Phase 5)

The central safety net. Every module has **Settings → Error workflow = SUB · Error Handler**. n8n starts it when a module's **automatic** run (webhook, schedule) **crashes**; manual editor runs never reach it. Expected failures don't come here either: they end at SUB · Finish run with a successful run. Tests: `tests/sub-workflows/error-handler*.test.js`, `guard-run-number.test.js`. Migration: `database/migrations/2026-12-10-phase-5-error-handler.sql`.

| File | n8n node | Node type | What it does |
|---|---|---|---|
| `01-describe-crash.js` | Describe the crash | Code | From the Error Trigger data: the module's log name, run number, failed node and error text (emails masked, 300 characters max). A failure inside a trigger (no run number) is still described |
| `02-record-and-release.sql` | Record + release | Postgres | One `failed` row in `automation_logs` (`workflow/crashed`) and releases the Shopify ticket labelled with **this** run's number, `processing` → `failed`, so the Guard lets Shopify's retry through. On error: continue |
| `03-build-alert.js` | Build alert | Code | The Slack text (always sent, even if the log write failed); escapes `& < >` so error text can't ping the channel (security fix L2) |
| `04-sweep-release.sql` | Release stuck tickets | Postgres | Every 20 minutes: Shopify tickets (`source = 'shopify'`, fix L1) still `processing` over 20 minutes are released (hard-crash backstop) |
| `05-sweep-alert.js` | Sweep result | Code | Nothing released → skip (no log, no Slack). Otherwise the log fields (`processed_events/sweep`) and the Slack text |

Nodes not in files: **Error Trigger**, **Join crash + result** (Merge by position), **Slack: crash alert** / **Slack: sweep alert** (SUB · Notify Slack), **Every 20 minutes** (Schedule), **Anything released?** (IF), **Log sweep** (SUB · Log Automation Event). SUB · Error Handler has no error workflow of its own.

**For any future Shopify module:** releasing a crashed run's ticket is safe only because each module also de-duplicates at the business level (`orders.shopify_order_id` UNIQUE, `abandoned_carts.checkout_id` and `inventory_logs.source_event_id` ON CONFLICT DO NOTHING). Keep such a check in new modules, and add the **Add run number** node before the Guard.

Query parameters for the Postgres nodes are written at the top of each `.sql` file.
