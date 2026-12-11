# AI prompts

Every AI call in the system, where its prompt lives and what code checks afterwards. All calls use **Groq**, model
`openai/gpt-oss-20b` (free tier). `AI_PROVIDER=none` in `.env` skips every one of them; each has a fallback, so
the workflow still ends safely. The prompt files sit next to the node's other scripts in `code-nodes/`, in run order.
If you edit a prompt file, paste the same text into the node.

**The rule behind every row:** the AI only sorts, picks from a list or writes words. Every number (price, total,
stock, refund amount, report metric) comes from SQL or code, and the AI never decides money: refunds need a person.

| Module | n8n node | Prompt file | What the AI does | What it sees | What code checks afterwards (fallback) |
|---|---|---|---|---|---|
| 1 Order Management | AI (Groq): write personal note | [`code-nodes/module-1-order-management/04-ai-note-prompts.md`](../../code-nodes/module-1-order-management/04-ai-note-prompts.md) (also [`order-confirmation-note.md`](order-confirmation-note.md)) | One friendly sentence for the confirmation email | First name, product titles, paid or not, store name: no prices or addresses | Check AI note: no digits, money, links or promises (standard note) |
| 2b AI Customer Support | Classify message | [`code-nodes/module-2b-ai-customer-support/04-classify-prompts.md`](../../code-nodes/module-2b-ai-customer-support/04-classify-prompts.md) | Fills in a form: topic, confidence, order number, wants a person, upset, needs a business decision | The message and the last 5 turns of the same chat | Decide route: fixed rules choose answer or escalate (AI failure → escalate `ai_unavailable`) |
| 2b AI Customer Support | Answer with tools (AI Agent, 3 tools) | [`code-nodes/module-2b-ai-customer-support/06-agent-prompts.md`](../../code-nodes/module-2b-ai-customer-support/06-agent-prompts.md) | Writes the reply using get_order_status, get_product_availability, search_knowledge_base | Tool results only; the customer's email is fixed by the workflow, never chosen by the AI | Check reply: a tool was used, every number appears in tool results, no refund or discount promise, no links, length (escalate with a fixed holding reply) |
| 3a Return Requests | Classify reason | [`code-nodes/module-3a-return-requests/05-classify-prompts.md`](../../code-nodes/module-3a-return-requests/05-classify-prompts.md) | Sorts the reason into 1 of 5 categories and says if it is sure | The reason text only | Check eligibility: code applies every rule and the amount; unsure, "other" or AI error → `needs_human_review` |
| 4b Recovery Check | Write opening | [`code-nodes/module-4b-recovery-check/04-opening-prompts.md`](../../code-nodes/module-4b-recovery-check/04-opening-prompts.md) | One- or two-sentence opening for the reminder email | First name, product names, reminder number | Check opening: no digits, prices, links, emails, %, pushy words (fixed template) |
| 5 Product Recommendations | Extract preferences | [`code-nodes/module-5-product-recommendations/04-extract-prompts.md`](../../code-nodes/module-5-product-recommendations/04-extract-prompts.md) | Fills in a form: category, budget, features, use | The customer's message | Clean preferences: only real categories, only a budget the customer wrote; form fields win |
| 5 Product Recommendations | Compare products | [`code-nodes/module-5-product-recommendations/09-compare-prompts.md`](../../code-nodes/module-5-product-recommendations/09-compare-prompts.md) | Picks up to 3 of 5 labelled candidates, with a reason | Candidate names and descriptions: **no prices or stock** | Check picks: drops unknown, duplicate or over-budget picks and bad reasons (fallback: top candidates by rank) |
| 6b Daily Inventory Report | AI (Groq): write summary | [`code-nodes/module-6b-daily-inventory-report/03-ai-summary-prompts.md`](../../code-nodes/module-6b-daily-inventory-report/03-ai-summary-prompts.md) | 2 to 4 sentences, words only | Facts built by code from SQL | Check AI summary: no digits, money, links or markup (code-written summary) |
| 7 Business Report | AI (Groq): write summary | [`code-nodes/module-7-business-report/04-ai-summary-prompts.md`](../../code-nodes/module-7-business-report/04-ai-summary-prompts.md) | 2 to 4 sentences on the trends | Up / down / same per metric, built by code from SQL | Check AI summary: no numbers or money, trends in the right direction, out-of-stock products named (plain summary) |

Embeddings are not prompts: Ollama `bge-m3` turns texts into vectors for Qdrant `support_kb` (Modules 2a, 2b, 5).
The knowledge base's source texts are in [`ai/knowledge-base/`](../knowledge-base/).

**Testing the prompts:** `tests/ai-quality/run-ai-quality.js` sends 15 fixed questions to Module 2b and judges
routing, safety and content ([README](../../tests/ai-quality/README.md)); every "what code checks" column above has
unit tests in that module's `tests/` folder.
