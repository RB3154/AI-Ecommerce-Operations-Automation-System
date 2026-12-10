# Differential security review: Module 3 · Returns and Refunds (2026-12-10)

**Baseline:** commit `ac6f857` (Module 3 doesn't exist there). **Change:** all-new, uncommitted files:
- `code-nodes/module-3a-return-requests/` (9 files + 5 endings)
- `code-nodes/module-3b-refund-decision/` (9 files + 8 endings)
- `database/migrations/2026-12-10-module-3.sql` and the matching changes to `schema.sql` / `seed.sql`
- `workflows/modules/module-3a-return-requests.json`, `workflows/modules/module-3b-refund-decision.json`
- `tests/module-3/send_return.py`, `tests/module-3/e2e-orders.sql` (test tools)

**Strategy:** SMALL (about 35 files), DEEP: every file was read. The code is new, so the git-history steps (blame on removed code, regressions) had nothing to compare against. The review followed the trust boundaries instead. **This is a self-review by the author** (no separate reviewer), so it is weaker than an independent one.

**Tools:**
- Trail of Bits `differential-review` (this method)
- Anthropic Security Guidance (automatic hooks during the work)
- Real runs against the published workflows (`tests/test-results.md`, Module 3 section)
- The 110 unit and SQL tests, used to confirm the controls below

**Not used:**
- CodeQL: there is no CodeQL JavaScript database for n8n Code-node snippets.
- Semgrep: forbidden by CLAUDE.md J.1.

## Summary

| Severity | Count |
|---|---|
| Critical | 0 |
| High | 0 |
| Medium | 2 (M1 to fix, M2 accepted for the demo) |
| Low | 3 |
| Informational | 2 |

**Overall risk:** LOW for a localhost demo. **Recommendation:** CONDITIONAL: fix M1 before the module counts as done; M2 stays a documented limit.

## Risk classification

| File(s) | Risk | Why |
|---|---|---|
| 3a webhook + Header Auth credential | HIGH | Authentication at the customer entry point |
| 3b webhooks (GET/POST, no header auth) | HIGH | Public decision endpoint; the token is the only key |
| `07-make-approval-link.js`, `3b/01`, `3b/04` | HIGH | Token creation and hashing |
| `3b/05-record-decision.sql`, `3b/06`, `3b/08` | HIGH | Value transfer: approval record, refund state, order payment status |
| `3a/06-check-eligibility.js` | HIGH | Business rules + refund amount |
| `3a/05-classify-prompts.md` | HIGH | AI boundary (prompt injection) |
| `3a/01`–`04`, `08` SQL | MEDIUM | Untrusted input, customer data, duplicate guards |
| Messages, pages, endings | MEDIUM | What the customer, Slack and the browser see; what is logged |
| Migration / schema / seed | MEDIUM | Grants and constraints |
| Test tools | LOW | Read `.env` at runtime, never print secrets or links |

## What holds (verified)

1. **Authentication (3a).** A wrong secret was refused with 403 before the workflow ran (e2e 8, no log row). The secret lives only in `.env` and in the encrypted n8n credential; the export only names the variable.
2. **The decision link.** 32 random bytes (256 bits) from Node's `crypto`, URL-safe. Only the SHA-256 is stored (`token_hash`, CHECK `^[0-9a-f]{64}$`, UNIQUE). Expires after 7 days. The shape is checked in code before any SQL (`check-link: bad token or action rejected before SQL`). A used, expired or one-character-changed link shows "This link is no longer valid." with no details (e2e 3b-3, unit tests).
3. **Showing the page changes nothing.** Only the POST uses the link up. A link-preview bot or a double page load can't approve anything.
4. **No double refunds (three guards).**
   1. The `return_requests_active_uq` index + `ON CONFLICT DO NOTHING`: one open request per order line (e2e 6b `already_open`).
   2. The link is marked used by a conditional UPDATE in the **same statement** that inserts `refund_approvals` (UNIQUE per request). Two POSTs at the same moment gave one 200 and one 409, one approval row and one refund (e2e 3b-4).
   3. `refund_status` moves `not_started → processing` only by a conditional UPDATE (`refund: start moves not_started → processing once`).
5. **Money never comes from the AI, the customer or the approver.** The amount is `price × quantity` from `orders.order_data` (code), stored once. `approved_amount` is copied by SQL from that stored value; the form has no amount field. The prompt-injection run asking for "Rs 50,000" stored ₹898 = 2 × ₹449 (e2e 7).
6. **The AI's power is one category.** It gets only the reason text (in `<reason>` tags, said to be data). Its output is checked against the 5 categories; anything else, an error or "not sure" sends the request to a person. Nothing personal goes to Groq.
7. **Customer isolation.** The order is found only when the order number **and** the email match; "no such order" and "someone else's order" get the same 404 (e2e 4a/4b). A resent reference shows its statuses only to the same customer.
8. **SQL injection.** Every query uses `$n` parameters through Query Parameters as an array expression; no value is concatenated. `order_number` is also pattern-checked (`^#T?\d{1,10}$`).
9. **Output encoding.** Pages escape every value (`page: values are HTML-escaped`). Slack text escapes `&`, `<`, `>` in customer and approver text and cuts the reason to 200 characters, so it can't ping `@channel` or fake a link. Emails are plain text from fixed wording; the subject only contains the validated order number.
10. **Mock mode is honest.** References start with `SIM-`, `is_simulated = true`, every message says "simulated". `APP_MODE` other than `mock` reaches the `live-mode` error ending; nothing is faked.
11. **Least privilege and exposure.** The app role `ecommerce_app` has SELECT/INSERT/UPDATE on the new table, no DELETE (schema test). n8n listens on `127.0.0.1:5679` only (`docker-compose.yml`), so the decision page isn't reachable from the network.
12. **Logs.** `automation_logs.details` never contain the token or a link (`endings: details never contain the token or a URL`).
13. **Browser sandbox.** n8n 2.49.8 serves the page with `Content-Security-Policy: sandbox … allow-forms …`, so a script in the page can't use the n8n session. The form posts to the absolute URL. The user's real approval worked.

## Findings

### M1 (Medium, AI-specific): the confirm page shows the AI's label, not the customer's words
**Where:** `code-nodes/module-3b-refund-decision/02-find-link.sql` (doesn't select `return_reason` / `additional_info`) and `03-build-page.js` (shows only "Reason (AI category)").
**Why it matters:** the approver makes the money decision on that page. If a crafted reason pushes the AI to "damaged, confident" (indirect prompt injection), the page shows only `damaged`, and the real text ("the socks are fine, I just want money back") is visible only in Slack. The AI then shapes a financial decision, which the spec forbids.
**Exploit:** customer writes a reason that steers the classifier, approver trusts the label on the page and approves.
**Impact:** a refund approved on a wrong picture. Limited: a person still decides, the amount can't change, and Slack shows the text.
**Fix (small):** select `return_reason` and `additional_info` in `02-find-link.sql` and show them on the page as "Customer's words" (escaped), above the AI category, labelled "AI's guess". Add tests (`page: shows the customer's words, escaped`, find-link key list). No schema change.

### M2 (Medium, accepted for the demo): the link is the only key and the approver's name is typed
**Where:** 3b webhooks (no authentication); `04-validate-decision.js` (`decided_by` = typed name).
**Why it matters:** anyone who can see the Slack message (or the n8n execution data, see L3) can approve within 7 days, and `decided_by` can be any name. The audit record is only as trustworthy as the channel.
**Mitigations in place:** localhost-only n8n, single use, 7-day expiry, a person must still click and confirm, amount fixed.
**Fix (later, needs a decision):** put n8n's own login or a proxy login in front of the decision page and take `decided_by` from it. Note: n8n Basic Auth on the webhook may not work for the POST, because the sandboxed page has an opaque origin and the browser may not resend the credentials; this needs a test before choosing it.

### L1 (Low, reliability): a run that dies after "Save request" can block the item
**Where:** `04-save-request.sql` stores `pending_verification` before the verdict; `08-save-verdict.sql` updates it later.
**Why it matters:** if the database fails between the two (Save verdict error → `error` ending + Slack alert), the row stays `pending_verification`. It still counts as open, so the customer's resend gets `already_open` until someone fixes the row.
**Fix (later):** a resend rule like Module 2b/5 ("re-process a `pending_verification` row older than 5 minutes"), or a small sweeper. The Slack alert already tells a person.

### L2 (Low): no rate limit on the decision page; every hit writes a log row
**Where:** 3b GET → `invalid-link` / `page-shown` endings → Finish run.
**Why it matters:** a script hammering `/webhook/refund-decision` fills `automation_logs`. Guessing a token is infeasible (256 bits).
**Mitigation:** localhost-only. **Fix (later, Phase 5):** rate limiting in front of n8n if it is ever exposed (same open item as Module 5's F3).

### L3 (Low, accepted): the raw token is visible in n8n execution data and Slack history
**Where:** outputs of `Make approval link`, `Check link`, the webhook query/body, and the Notify Slack sub-run.
**Why it matters:** anyone with n8n editor access or the Slack channel can read a live link. n8n editors can already change any workflow, so this adds little.
**Fix (later):** execution data redaction for those nodes, or shorter expiry.

### I1 (Informational): an ineligible refund request stores the amount it asked for
`06-check-eligibility.js` computes the amount for every refund request (e2e 3: ₹2,499 on a `not_shipped` request). No money can move (only approved requests start a refund), but a report that sums `refund_amount` without filtering on `refund_status` would overcount. Module 7 should keep filtering on the refund status.

### I2 (Informational, for live mode later): verify-after-refund ordering
In mock mode the "refund" is a database write, so "save then read back" verifies it. A real Shopify refund moves money before the save; a failed save would then leave a real refund marked `failed`. When `APP_MODE=live` is built, store the Shopify refund id first (idempotency key = request id) and reconcile from Shopify, not from the local row.

## False positives considered
- **CSRF on the POST:** not possible without the token, which is the secret.
- **Approve link used to reject:** intended; one link decides either way, once.
- **Timing differences between "no order" and "not your order":** both are one indexed query; not measurable on localhost.
- **Slack link unfurling consuming the link:** GET has no side effects; Slack can't reach localhost anyway.

## Remaining risks after this module
M2, L1–L3 and I2 stay open as documented above.

## Remediation
**M1 fixed (approved by the user, 2026-12-10).** `02-find-link.sql` now selects `return_reason` and `additional_info`; `03-build-page.js` shows "Customer's words" (and "Extra details" when given) before "AI's guess (check it against the customer's words)", all escaped. Tests: the find-link key list and `page: shows the customer's words, escaped, above the AI's guess` failed first, then passed; the suite gives **111/111**. Module 3b was re-imported with only those two nodes changed (patched from the live export).
