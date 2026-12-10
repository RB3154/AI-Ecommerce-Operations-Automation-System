# Module 4 · Abandoned Cart Recovery: design

Status: draft for the user's approval (10 Dec 2026). Spec: `N8N PROJECT PDFS/N8N PROJECT 2.pdf`, Module 4 (pages 9–10).

## Intent and why

A shopper puts items in the cart and leaves without paying. The store wants to remind them, kindly, at most twice,
and to stop the moment they buy. It is a portfolio module: it must show the spec's flow end to end (Shopify event →
saved → timed reminders written by AI → stop on purchase) while keeping the project's rules: numbers come from data
and code, never from the AI; nothing pushy; mock data is labelled simulated.

## Goals

1. Save every abandoned checkout Shopify reports (`checkouts/create`), once, after checking it really came from Shopify.
2. Send **reminder 1 one day after the cart was left**, and **reminder 2 one day after reminder 1**. Never more than 2.
3. **Stop for good** when the customer buys (cart → `recovered`, linked to the order) or after **3 days** (cart → `exhausted`).
4. Only email shoppers who **ticked "email me news and offers"** (Shopify's `buyer_accepts_marketing`).
5. The AI writes a short, warm, personal opening; code adds the items, prices, total and checkout link from stored data.
6. Record every email (what was sent, AI or template, sent or failed) and never send the same reminder twice.

## Non-goals (decided by the user, 10 Dec 2026)

1. **No discounts or codes**, in any reminder.
2. **No "stop" / unsubscribe line or link** for now (nothing reads replies; a real stop link is a later improvement).
3. **No quiet hours**: emails go out whenever they fall due.
4. No Slack message per email (only failures alert, like every module).
5. Only `checkouts/create`. `checkouts/update` (for example an email added later) is not handled; such carts are
   saved but, without an email, never contacted.
6. No SMS or WhatsApp.

## Anti-goals (a failure even if it "works")

1. A third email, a second copy of the same reminder, or any email after a purchase or after day 3.
2. An email to someone who did not tick the marketing box.
3. A price, total or discount in an email that did not come from the stored cart (the AI never writes a number).
4. Pushy wording ("hurry", "last chance", "only X left", countdowns).
5. One bad cart stopping the reminders for every other cart in the same run.

## Constraints

- n8n 2.49 (localhost:5679), Postgres `ecommerce` (role `ecommerce_app`: select/insert/update, no delete), Groq
  `openai/gpt-oss-20b` (AI_PROVIDER `groq` or `none`), Mailpit for email, `APP_MODE=mock`.
- Reuse: `SUB · Shopify Webhook Guard` (signature + repeat check, as Modules 1 and 6a), `SUB · Finish run`
  (log + error alert), `SUB · Notify Slack` (only through Finish run).
- Code nodes are kept as files in `code-nodes/<workflow>/NN-name.ext`; canvases use numbered stage sticky notes.
- The existing `abandoned_carts` table and the `abandoned_cart` setting are used and extended, not replaced.

## Approaches considered

1. **Scheduled check only:** 4b alone; new carts only from seed/test data. Simplest, but nothing ever feeds it in
   live mode.
2. **Shopify webhook + scheduled check (chosen by the user):** 4a saves carts as Shopify reports them; 4b sends the
   reminders on a schedule. The pieces already exist (webhook guard, `tests/send_webhook.py`, a sample
   `checkouts/create` payload), and a real store later needs no redesign. One more small workflow than option 1.
3. *(Dropped)* n8n Wait node per cart (sleep 24 h inside one execution per cart): fragile across restarts and
   impossible to cancel cleanly on purchase.

## Design

### Timing (setting `abandoned_cart`, changed by the migration)

`{"first_contact_after_hours": 24, "follow_up_after_hours": 24, "max_attempts": 2, "expire_after_days": 3, "max_carts_per_run": 50}`
4b runs **every 6 hours**, so an email may go out up to 6 hours after it falls due (accepted by the user). The worst
case still sends reminder 2 before day 3 (24 + 6 + 24 + 6 = 60 h < 72 h).

### Workflow A · "Module 4a · Cart received" (webhook `POST /webhook/shopify/checkouts-create`)

1. **Webhook** (raw body kept for the signature) → **SUB · Shopify Webhook Guard**: `rejected` → 401;
   `duplicate` → 200, nothing changes; `process` → go on.
2. **Validate checkout** (Code): needs `id` and at least one line item with quantity ≥ 1 and price ≥ 0; otherwise
   400. Takes `email` (lower-cased), first name (`customer.first_name`, else none), `buyer_accepts_marketing`
   (true only if exactly `true`), `abandoned_checkout_url`, `completed_at`, line items (product id, variant id, sku,
   title, quantity, price). **Cart value = Σ quantity × price, computed here**, rounded to paise.
3. **Already completed?** (`completed_at` set): 200, not saved (ending `skipped`).
4. **Save cart** (SQL, one statement): find the customer by email (guest → `customer_id` NULL; email and first name
   kept in `checkout_data`), insert into `abandoned_carts` with `recovery_status = pending`,
   `next_follow_up_at = created_at + 24 h`, the consent flag, `is_simulated` = true in mock mode.
   `ON CONFLICT (checkout_id) DO NOTHING` → a second delivery of the same checkout (new webhook id) is a duplicate.
5. **Reply** 200 → **Finish run** (marks the guard's `processed_events` row completed/failed, as Modules 1/6a).

### Workflow B · "Module 4b · Recovery check" (Schedule every 6 h, plus a manual trigger for testing)

1. **Settings + clock** (Code): reads the `abandoned_cart` setting, fixes "now" once for the whole run.
2. **Close finished carts** (SQL, one statement, before any email):
   - **recovered**: an order exists whose `order_data->>'checkout_id'` equals the cart's checkout id (real Shopify),
     **or** an order by the same customer (by customer id, or by email for guests) created after the cart, not
     `voided`. Sets `recovery_status = recovered`, `recovered_order_id`, `next_follow_up_at = NULL`.
   - **cancelled**: no marketing consent or no email (reason kept in `checkout_data.recovery_note`).
   - **exhausted**: older than `expire_after_days`.
   Only carts in `pending` / `contacted` are touched. Returns the counts for the log.
3. **Find due carts** (SQL): `pending`/`contacted`, `next_follow_up_at <= now`, `recovery_attempts < max_attempts`,
   oldest first, **at most `max_carts_per_run` (50)** per run (the rest wait for the next run). Returns items, value, first name,
   email, recovery URL, attempt number (= attempts + 1) and, for reminder 2, reminder 1's opening text.
4. **For each cart** (Loop Over Items, one at a time):
   1. **Claim the reminder** (SQL): insert `abandoned_cart_messages (cart_id, attempt_number, status = sending)`.
      `UNIQUE (cart_id, attempt_number)`; a row already there means another run took it → skip this cart. A
      reminder is never claimed twice, not even after it failed (decided by the user, 10 Dec 2026).
   2. **AI turned on?** → **Write opening** (Groq, Basic LLM Chain + structured output `{opening}`): input = first
      name, item titles and quantities, whether it is reminder 1 or 2, and reminder 1's opening (so 2 differs). No
      prices, no email, no ids. On error: continue.
   3. **Check opening** (Code): keep it only if 1–400 characters, **no digits**, no URL or `@`, none of a fixed list
      of discount/pushy words and phrases (discount, %, coupon, promo, sale, deal, free shipping, hurry, last chance,
      limited time, only … left, expires, act now, today only, don't miss, …). Single common words such as "only"
      or "free" are not banned on their own ("feel free to…" is fine). Otherwise use the **template** for that reminder number. `writer = ai |
      template`.
   4. **Build email** (Code, plain text): subject by code (reminder 1 "You left something in your cart", reminder 2
      "Your cart is still waiting"); opening; the item list and total formatted from the stored cart (₹, Indian
      grouping); the checkout link; "Stride & Sound support". Mock mode adds nothing customer-visible but the cart is
      `is_simulated`.
   5. **Send email** (Mailpit; Retry On Fail: **3 tries in total, 5 seconds apart**; on error continue). Decided by
      the user, 10 Dec 2026: no waiting for the next run.
   6. **Record result** (SQL, one statement): message row → `sent` / `failed` (+ subject, body, writer, error).
      **Sent or failed, the reminder counts:** `recovery_attempts + 1`, `next_follow_up_at = now + 24 h` (after the
      last reminder: NULL; day 3 then makes the cart `exhausted` unless it is recovered first). Only on `sent`:
      cart → `contacted`, `last_contacted_at = now`. The cart is **never** marked `failed` for an email failure; it
      simply gets its next reminder at the normal time, with the same 3 tries (decided by the user).
      Reminder 2's AI input includes reminder 1's opening only if reminder 1 was actually sent.
5. **Ending** → **Finish run**: `success` (nothing failed, all openings by AI or AI off), `partial` (an email failed or
   a template replaced a bad/failed AI answer), `error` (a closing/finding query failed → Slack alert). Details carry
   counts only (closed, due, sent, failed, template used), never emails or names.

### Endings

| Workflow | Ending | HTTP / outcome |
|---|---|---|
| 4a | saved | 200 · success |
| 4a | duplicate (guard, or checkout already saved) | 200 · skipped |
| 4a | already completed | 200 · skipped |
| 4a | invalid checkout | 400 · rejected |
| 4a | bad signature | 401 · rejected (guard) |
| 4a | database failure | 500 · error (alert) |
| 4b | run done | success / partial |
| 4b | database failure (close or find) | error (alert) |

### Database changes (one migration, `database/migrations/2026-12-10-module-4.sql`, mirrored in schema/seed)

1. `abandoned_carts.accepts_marketing BOOLEAN NOT NULL DEFAULT false` (no consent = no email).
2. New table `abandoned_cart_messages`: id, cart_id → abandoned_carts, attempt_number (1–2), status (`sending`,
   `sent`, `failed`), writer (`ai`, `template`), subject, body, error_message, created_at, sent_at;
   `UNIQUE (cart_id, attempt_number)`; grants select/insert/update to `ecommerce_app` (no delete).
3. Setting `abandoned_cart` updated to 24 / 24 / 2 / 3 / 50 (only if it still holds the old default, so an owner's
   own change survives).
4. Seeded carts are left as they are; the first 4b run will close them (all are older than 3 days; #1008's cart →
   `recovered`). Module 7 then counts them accordingly.

### Security (first pass: trust boundaries, to hand the security review)

| Boundary | What crosses it | What protects it today / in this design |
|---|---|---|
| Internet → 4a webhook | the checkout JSON | Shopify HMAC signature + webhook-id repeat check (existing guard) |
| Shopify payload → database | email, names, titles, prices, checkout URL | signed by Shopify; validated types/lengths in Validate checkout; parameterised SQL |
| Payload text → AI prompt | first name, product titles | treated as data in tags; the AI gets no prices, email or ids |
| AI → email | the opening sentence(s) | Check opening (no digits/URLs/discount/pushy words, length) or template |
| Stored cart → email | items, prices, total, checkout URL | built by code; plain-text email; sent only to the cart's own email |
| Schedule → 4b | nothing external | claim row + one-statement updates against overlapping runs |

Assumptions with **nothing enforcing them yet** (for the review): the checkout URL is trusted because the payload is
signed (no check that it starts with the store's address); guest matching by email trusts Shopify's email field; a
reminder whose claim row stays `sending` after a crash is never retried (same shape as Module 3's L1).

## Tests

- Unit tests (harness, real Code-node files): validate checkout, cart value, check opening (each rule), build email,
  endings. SQL tests in BEGIN … ROLLBACK: save cart (new, duplicate, guest), close carts (each rule, untouched
  statuses), find due (timing, limit, attempt cap), claim (double claim, retry after failed), record result.
- End-to-end (test carts with `test-` / `33000091xx` ids, Mailpit only, Slack only on alerts): a webhook cart saved
  and not emailed yet; reminder 1 for a 25-hour-old cart; reminder 2 for one contacted 25 hours ago with a different
  opening; a cart whose customer bought → recovered, no email; no consent → cancelled; 4-day-old → exhausted; bad
  signature 401; same webhook again → duplicate.
- Editor tests file `MODULE-4-EDITOR-TESTS.md` (8–10 per workflow, every ending, pinned data; n8n autosaves drafts).

## Calls made by Claude (not decided by the user; check these)

1. 4b handles **at most 50 carts per run** (stored in the `abandoned_cart` setting as `max_carts_per_run`, so it can
   be changed without editing the workflow); the rest wait for the next run.
2. **Any** later order by the same customer counts as "bought" (not only the same items): once they have bought,
   no more reminders.
3. *(Replaced by the user's decision: a failed email gets 3 tries 5 s apart; if all fail, that reminder counts as
   used and the cart moves on to its next reminder. See step 4.6.)*
4. Subjects are fixed by code; the AI writes only the opening sentence(s), never the items or prices.
5. A run where the template replaced a bad or failed AI answer is logged `partial`, so it can be noticed.
6. Guests (email not in our customer list) are saved and can be reminded if they ticked the box.

## Left to the builder

The exact template wording; the full banned-word list; the AI prompt text; node names and canvas stages; the
test-cart setup script; how the guard result is wired (copy Module 6a's pattern). Before building 4a, confirm the
Checkout payload field names (`buyer_accepts_marketing`, `completed_at`, `abandoned_checkout_url`) against Shopify's
docs: they were confirmed for the Order resource only (Context7, 10 Dec 2026), and orders carry `checkout_id`.
