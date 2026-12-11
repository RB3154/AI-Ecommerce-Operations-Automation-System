# Customer journey (Phase 6)

One made-up customer goes through five workflows, in order, and each step is checked in the database and Mailpit:

| Step | Workflow | Sent | Checked |
|---|---|---|---|
| 1 | Module 1 · Order Management | a signed `orders/create` (1 pair of Stride Lite Running Shoes, ₹2,499, paid, shipped), then the same delivery again | one simulated order + customer; the copy answered `duplicate`; confirmation email |
| 2 | Module 2b · AI Customer Support | "Where is my order #…?" | `order_inquiry`, `answered`, the reply names only that order |
| 3 | Module 3a · Return Requests | return of the shoes, "The sole of the left shoe arrived torn" | return for that order waiting for a human (`approval_status = pending`); "return received" email |
| 4 | Module 3b · Refund Decision | **nothing: you click Approve in Slack** (the script waits up to 15 minutes) | approved, `refund_status = simulated`, `SIM-…` reference, ₹2,499; decision email |
| 5 | Module 7 · Business Report | its metrics SQL for today, read-only, before step 1 and after step 4 | today's orders +1 and refunds +₹2,499 |

```
node tests/journey/run-journey.js --dry    # shows what would be sent, sends nothing
node tests/journey/run-journey.js          # real run
```

- **Sends real messages:** 3 Mailpit emails to `journey-<run>@example.com`, Slack messages (new order, return approval links, refund). Ask first.
- **Never approves a refund by itself.** If nobody decides within 15 minutes, step 4 fails with "not decided".
- Needs Docker running and Modules 1, 2b, 3a, 3b published (a 404 stops it with "Not published: …").
- Each run uses fresh ids (order `#9xxxxxxx`, email `journey-<run>@example.com`), so runs never mix. Journey orders and refunds are mock data, marked `simulated`, and appear in the next real daily report.
- Secrets come from `.env` at runtime and are never printed; emails are masked in the output.
- The pure checks are unit-tested: `node --test tests/journey/checks.test.js`.
