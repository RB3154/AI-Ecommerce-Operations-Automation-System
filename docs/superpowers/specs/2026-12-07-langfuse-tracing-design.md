# Langfuse tracing — design (short)

Date: 2026-12-07. Status: approved by the user 2026-12-07 (delete the spike workflow; keep manual-run tracing on).

## Intent
Record every AI call the system makes in Langfuse (EU cloud, project "My Project"): the model, token usage, timing, and
which workflow run it belonged to. That way a strange AI result can be traced back, and AI usage can be watched over time.

## Goals
- Every Groq call in Modules 1, 6b and 7 (and later 2b) appears in Langfuse with exact token counts, model, latency,
  workflow name and n8n execution id.
- Records appear right away (no polling delay).
- No change to the working modules or their Groq nodes.

## Non-goals (for now)
- The question and answer **text** in Langfuse. Deferred to Module 2b (see "Later").
- Cost figures (Groq's free tier; Langfuse has no price for this model).

## Anti-goals
- Tracing must never slow down or break a workflow run.
- No secrets in git; no real customer data sent to Langfuse.

## Approaches considered
| # | Approach | Trade-off | Decision |
|---|---|---|---|
| 1 | **n8n's built-in OpenTelemetry tracing → Langfuse OTLP** | Instant, zero workflow changes, tokens + timing + every step; no prompt/answer text for normal AI nodes | **Chosen now** |
| 2 | Option 1 + an exporter workflow that adds the text | Everything in Langfuse, PII-masked text; two systems, matching runs to traces needs testing | **Planned for Module 2b** |
| 3 | Exporter workflow only (reads saved runs every 15 s) | Text + tokens, PII masking; ~15 s late, n8n API key, depends on n8n's internal format | Not chosen |
| 4 | Replace Groq nodes with plain HTTP requests (or a "SUB · Ask Groq" helper) | Exact tokens + text, instant; reworks 3 tested modules, can't power the 2b AI Agent | Rejected by the user |
| 5 | Middleman (LiteLLM / Langfuse AI Gateway beta) or community nodes | Extra service or beta/unofficial; still needs node swaps | Not chosen |

The earlier plan "SUB · Trace to Langfuse" (decided 2026-12-04) is replaced by approach 1.

## Design
- n8n 2.49.8 environment (docker-compose.yml, n8n service):
  - `N8N_OTEL_ENABLED` (from `.env`, default `false`)
  - `N8N_OTEL_EXPORTER_OTLP_ENDPOINT` = `${LANGFUSE_BASE_URL}/api/public/otel` (base URL; n8n adds `/v1/traces`)
  - `N8N_OTEL_EXPORTER_OTLP_HEADERS` = `Authorization=Basic ${LANGFUSE_OTEL_AUTH},x-langfuse-ingestion-version=4`
  - `N8N_OTEL_TRACES_PRODUCTION_ONLY` (from `.env`, default `true`: only webhook/schedule runs are traced).
    The user chose `false` in `.env` for now, so manual editor runs are traced too while they test a lot.
- `.env` (gitignored): `N8N_OTEL_ENABLED=true`, `LANGFUSE_OTEL_AUTH` = base64 of `<public key>:<secret key>`.
  `.env.example` documents both and how to generate the value.
- What Langfuse receives per run: a `workflow.execute` trace, one `node.execute` span per node, and a GENERATION for each
  chat-model node with `gen_ai.usage.input_tokens/output_tokens`, `gen_ai.request.model`, `gen_ai.provider.name=groq`.
- Privacy: n8n does not send prompt or answer text for these nodes, so no customer data leaves the machine.

## Verified (spike, 2026-12-07)
- Langfuse OTLP endpoint + key accepted a test POST (HTTP 200) from inside the n8n container.
- Execution 244 (throwaway spike workflow, Basic LLM Chain + Groq Chat Model): trace in Langfuse with a GENERATION
  for "Groq Chat Model": input 87 / output 123 / total 210 tokens, model `openai/gpt-oss-20b`, latency 1.28 s,
  workflow name and execution id in metadata. `input` and `output` were empty.
- n8n logs `Failed to connect to OpenTelemetry OTLP endpoint during startup` because its startup check calls the base URL
  (Langfuse answers 404 there). Harmless: exporting works.
- Manual (editor) runs are only traced with `N8N_OTEL_TRACES_PRODUCTION_ONLY=false`.

## Left to the builder
- Document the settings (`.env.example`, `docs/setup-guide.md`) and record the results in `tests/test-results.md`.
- Confirm with one real production run (for example Module 6b's 09:00 schedule) that the Groq generation appears.
- Remove the spike workflow `SPIKE · OTel to Langfuse (throwaway)` (with the user's OK).

## Later (Module 2b)
Add the exporter (approach 2) so questions and answers, with personal details masked, are attached to the same traces,
for reading, searching and grading the support bot's replies. It needs its own test of how runs are matched to traces.
