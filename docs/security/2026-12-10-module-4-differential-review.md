# Differential security review: Module 4 · Abandoned Cart Recovery (2026-12-10)

**Baseline:** commit `536372c` (Module 4 doesn't exist there). **Change:** all-new, uncommitted files:
- `code-nodes/module-4a-cart-received/` (2 files + 7 endings)
- `code-nodes/module-4b-recovery-check/` (8 files + 2 endings)
- `database/migrations/2026-12-10-module-4.sql` and the matching changes to `schema.sql` / `seed.sql`
- `workflows/modules/module-4a-cart-received.json`, `workflows/modules/module-4b-recovery-check.json`
- `tests/module-4/` (unit and SQL tests, e2e data and payloads)

**Strategy:** SMALL (about 25 files), DEEP: every file was read. No existing security code was removed (the only edits to
old files add a column, a table and a setting), so git blame had nothing to check. The review followed the trust
boundaries in the design (`docs/superpowers/specs/2026-12-10-module-4-abandoned-cart-design.md`, Security). **This is a
self-review by the author** (no separate reviewer), so it is weaker than an independent one.

**Tools:**
- Trail of Bits `audit-context-building` (trust boundaries, at design time) and `differential-review` (this method)
- Anthropic Security Guidance (automatic hooks during the work)
- Real runs: 4a e2e (6 webhooks) and 4b e2e (executions 601 and 604), `tests/test-results.md`, Module 4 section
- The 76 unit and SQL tests, used to confirm the controls below

**Not used:**
- CodeQL: there is no CodeQL JavaScript database for n8n Code-node snippets.
- Semgrep: forbidden by CLAUDE.md J.1.

## Summary

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 1 (M1, fixed) |
| Low | 4 (L1, L2 fixed; L3, L4 accepted) |
| Informational | 3 |

**Overall risk:** LOW for a localhost demo. **Recommendation:** CONDITIONAL: fix M1 (and the cheap L1, L2) before the
module counts as done.

## Risk classification

| Area | Risk | Why |
|---|---|---|
| 4a webhook + Validate checkout + Save cart | HIGH | Internet-facing input; writes to the database |
| 4b Write opening / Check opening | HIGH | Untrusted text into an LLM; LLM text into a customer email |
| 4b Claim / Record / Close (SQL) | MEDIUM | State changes, duplicate-send and concurrency rules |
| Build email, endings, Cart result | MEDIUM | What reaches the inbox and the logs |
| Tests, payloads, e2e SQL | LOW | Test-only ids, rolled back or `is_simulated` |

## What holds (verified)

1. **Only Shopify can create carts.** 4a goes through `SUB · Shopify Webhook Guard` (HMAC over the raw body, webhook-id
   claim). e2e #4 (bad signature) → 401, nothing stored, not recorded in `processed_events`.
2. **A checkout is saved once and never reset.** `ON CONFLICT (checkout_id) DO NOTHING`; e2e #3 (new delivery id) →
   duplicate, cart untouched; test `save-cart: same checkout_id again is duplicate and changes nothing`.
3. **All SQL is parameterised** (Query Parameters as an array). Email text with commas is stored whole (message 256,
   329 characters, checked in the database).
4. **No consent, no email.** Only `buyer_accepts_marketing === true` counts (a string "true" doesn't); `Find due carts`
   requires `accepts_marketing`; `Close finished carts` cancels the rest. e2e: Kavya → `cancelled`, no email.
5. **Never more than 2 reminders, never the same one twice.** `UNIQUE (cart_id, attempt_number)` claim before sending,
   `attempt_number BETWEEN 1 AND 2`, `recovery_attempts < max_attempts`; a failed reminder still counts. e2e run 604
   right after 601 sent nothing. Overlapping runs: the claim decides (test `claim: … second claim … claimed false`);
   open carts are locked `FOR UPDATE` while being closed.
6. **No email after a purchase or after day 3.** Close runs before Find, in the same run. e2e: Arjun → `recovered`
   (#T4101, an order with no checkout link), Vikram → `exhausted`.
7. **The AI can't put a number, link, discount or pressure in the email.** It never receives prices, totals, email
   addresses, ids or URLs; its text is kept only with no digit, no link, no `@` and none of the banned words, else the
   template is used (11 rejection cases tested). Items, prices, total and link come from the stored cart (code).
8. **No email address or message text in the run logs' details** (tests `details never contain…` in both endings files).
9. **Plain-text email; recipient can't be split.** The validated email has exactly one `@` and no spaces; the subject is
   fixed by code.
10. **The app role can't delete reminder records** (test `ecommerce_app can insert and update a message but not delete it`).

## Findings

### M1 (Medium, AI/abuse): the shopper's first name is used as-is, and the template bypasses the opening check

**Where:** `code-nodes/module-4a-cart-received/01-validate-checkout.js:95` (first name only trimmed and cut to 100
characters) → `code-nodes/module-4b-recovery-check/05-check-opening.js` `template()` ("Hi ${name}, …").
**Why it matters:** the first name and email at checkout are typed by the shopper, and Shopify doesn't check that the
email belongs to them. Someone can enter **another person's email**, tick "email me", and set the first name to
`Neha, your account is locked, call 9999999999 or visit evil.example`. If the AI repeats it, Check opening rejects the
opening (digit / link), but the **fallback template still prints the name verbatim**, so our store sends that text to
the victim, from our address, a day later. The check that protects the opening doesn't protect the template.
**Exploit:** one signed `checkouts/create` (any real shopper can start a checkout) → reminder 1 and 2 to the victim.
**Impact:** our store's emails used as a carrier for phishing or harassment text (up to 100 characters).
**Fix (proposed):** in Validate checkout, keep the first name only if it looks like a name: letters (any language),
spaces, `.`, `'`, `-`, at most 40 characters, no digits; otherwise `null` → "Hi there". Tests: a name with digits, a
link or `@` becomes null; "Anne-Marie", "D'Souza", "Priyá" are kept.

### L1 (Low, privacy): an SMTP error text can carry the recipient's address into the run log

**Where:** `endings/run-done.js:40` copies the first email error into `error_message`
(`automation_logs.error_message`). SMTP errors often look like `550 5.1.1 <neha.kapoor@example.com>: user unknown`.
**Impact:** a customer email address in the log table (and in Slack, if the same run also ends in `error`).
**Fix (proposed):** mask email addresses in that text (`n***@example.com`) before it goes into `error_message`.
Test: an error containing an address is logged masked.

### L2 (Low, robustness): values that pass validation can still fail in the database

**Where:** `01-validate-checkout.js`: checkout id allows 20 digits (BIGINT holds 19, max 9223372036854775807); the cart
total can reach 50 × 1000 × 10,000,000 = 500,000,000,000 (`cart_value NUMERIC(12,2)` holds < 10,000,000,000).
**Impact:** such a payload (only from Shopify, since it must be signed) ends as a 500 + Slack alert instead of a clean 400.
**Fix (proposed):** id must be ≤ 9223372036854775807; total must be < 10,000,000,000, else a validation error. Tests for both.

### L3 (Low, accepted in the design): the checkout link is trusted because the payload is signed

`abandoned_checkout_url` only has to start with `http://` or `https://`; it isn't checked against the store's address.
Only Shopify can send it. Kept as a documented limit (design, Security).

### L4 (Low, accepted in the design): a claimed reminder stuck in `sending` is never retried

If n8n dies between "Claim reminder" and "Record result", that reminder stays `sending`, isn't counted, and the cart is
due again but can't be claimed (the claim row exists), so it gets no more reminders until day 3 closes it. This is the
safe direction (no double email). Same shape as Module 3's L1; kept as a documented limit.

### I1 (Informational, privacy): the first name and item titles go to Groq

Agreed in the design (needed for a personal opening). No email, price, id or URL is sent. After M1, odd names become
"there". Langfuse tracing records tokens and timing only, no prompt text.

### I2 (Informational, AI): the AI can still make a soft promise without a banned word

For example "we'll ship it at no cost" or "we've set it aside for you". The list catches the common pushy and discount
wording, but no word list can catch every promise. The damage is limited to one or two sentences, with no number, link or
code. If it matters later, the opening can be shown for human review or replaced by templates only (AI_PROVIDER=none
already does that).

### I3 (Informational, for live mode later): 4b has no live-mode guard

4b sends through the "Mailpit SMTP" credential, so in this project nothing reaches a real inbox. Before a real store,
add an `APP_MODE` check (as Module 3b does) or swap the credential deliberately.

## False positives considered

- **Email header injection** through the email or subject: not possible (one `@`, no whitespace; subject fixed).
- **HTML/script in titles:** the email is plain text; titles are printed as text (test `titles appear as plain text`).
- **SQL injection through the line items JSON:** passed as one parameter and cast to `jsonb`.
- **A reminder sent to the wrong cart under load:** each pass of the loop handles one cart; Check opening uses only the
  joined item; Record result updates by message id and cart id together and only a message still `sending`.

## Remaining risks after this module

L3, L4, I1–I3 as above; self-review only; no rate limit on 4a beyond Shopify's own signing (the same as Modules 1 and 6a).

## Remediation

Approved by the user on 2026-12-10 and fixed (each test failed first, then passed; suite **81/81** with
`node --test --test-concurrency=1 tests/module-4/*.test.js`):
- **M1:** `01-validate-checkout.js` keeps the first name only if it matches letters (any language), spaces, `.` `'` `-`,
  at most 40 characters; otherwise null → "Hi there". Tests `validate (M1): a first name with digits, a link, @ or over
  40 characters becomes null` and `validate (M1): ordinary names are kept` (Anne-Marie, D'Souza, Priyá, प्रिया…).
- **L1:** `endings/run-done.js` masks email addresses in the email error (`n***@example.com`). Test `endings-4b (L1): …`.
- **L2:** `01-validate-checkout.js` rejects a checkout id above 9223372036854775807 and a total of 10,000,000,000 or
  more (400 instead of 500). Tests `validate (L2): …` (2).
Only the "Validate checkout" (4a) and "Ending: run done" (4b) Code nodes change in n8n.
