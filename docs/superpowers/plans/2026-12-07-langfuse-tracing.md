# Langfuse Tracing (n8n built-in OpenTelemetry) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every n8n run, including each Groq call with exact token counts, shows up in Langfuse instantly, without changing any workflow.

**Architecture:** n8n 2.49.8's built-in OpenTelemetry exporter sends OTLP/HTTP spans straight to Langfuse Cloud EU. The settings live in `docker-compose.yml` (n8n service) and are read from `.env`. The compose settings and `.env` values were already added and proven in the spike (execution 244). What's left is documentation, cleanup and a real-run check.

**Tech Stack:** n8n 2.49.8 (OpenTelemetry), Langfuse Cloud EU (OTLP endpoint `/api/public/otel`), Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-07-langfuse-tracing-design.md`

## Global Constraints
- No secrets in git: `LANGFUSE_OTEL_AUTH`, `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` only in `.env`. `.env.example` has empty placeholders.
- Endpoint = `${LANGFUSE_BASE_URL}/api/public/otel` (base URL, not `/v1/traces`). Headers = `Authorization=Basic ${LANGFUSE_OTEL_AUTH},x-langfuse-ingestion-version=4`.
- `N8N_OTEL_ENABLED` defaults to `false` and `N8N_OTEL_TRACES_PRODUCTION_ONLY` defaults to `true` in compose. The user's `.env` has `true` and `false`.
- No workflow changes. No restarts unless the user agrees (none are needed in this plan).
- Never claim tracing works for a run without seeing the GENERATION in Langfuse.

## Review Focus
1. Langfuse unreachable or key wrong: workflow runs must still succeed. Check that a normal run (Task 2) has execution status `success` no matter what.
2. The harmless startup warning "Failed to connect to OpenTelemetry OTLP endpoint during startup" must be explained in the setup guide, so nobody "fixes" a working setup.
3. A fresh install without `LANGFUSE_OTEL_AUTH`: compose must still start, because `N8N_OTEL_ENABLED` defaults to `false`. Check `docker compose config` with the variable unset (Task 1).
4. Personal data: the GENERATION must have empty `input`/`output` (no prompt text sent). Check this in Task 2.
5. Turning tracing off: set `N8N_OTEL_ENABLED=false` + `docker compose up -d n8n`. This is documented, not run.

---

### Task 1: Document the settings and remove the spike

**Files:**
- Modify: `.env.example` (add a "Langfuse tracing" block)
- Modify: `docs/setup-guide.md` (new section "Langfuse tracing (Phase 3)", after "Ollama: GPU or CPU")
- Modify: `CLAUDE.md` section I.1, the Langfuse Project MCP status line
- n8n: archive the workflow `spikeOtelLangfu1`

**Interfaces:**
- Produces: documented variables `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL=https://cloud.langfuse.com`, `N8N_OTEL_ENABLED`, `LANGFUSE_OTEL_AUTH`, `N8N_OTEL_TRACES_PRODUCTION_ONLY`.

- [ ] **Step 1:** `.env.example`: add the six variables with empty secrets. Include a one-line generate command for `LANGFUSE_OTEL_AUTH` (base64 of `public:secret`, no trailing newline) and say that the keys come from Langfuse → Project settings → API keys.
- [ ] **Step 2:** `docs/setup-guide.md` section. Cover:
  - what gets sent: the trace, one span per node, and a GENERATION for each Groq call with tokens and model, but no question/answer text;
  - how to turn it on and off (edit `.env`, then `docker compose up -d n8n`, then refresh the editor);
  - the startup warning is harmless;
  - manual runs are only traced with `N8N_OTEL_TRACES_PRODUCTION_ONLY=false`;
  - where to look: Langfuse → Traces, and match the trace to n8n via the metadata `n8n.execution.id`.
- [ ] **Step 3:** `CLAUDE.md` I.1 Langfuse line: "App tracing: n8n built-in OpenTelemetry → Langfuse OTLP (since 2026-12-07; tokens/model/timing, no prompt text). Prompt/answer text via an exporter is planned for Module 2b. SUB · Trace to Langfuse dropped."
- [ ] **Step 4: Verify.** Run `git diff --stat`, then `git grep -nE "sk-lf-|pk-lf-[a-z0-9]{8}" -- . ':!*.md'`. Expected: no output from the grep. Run `LANGFUSE_OTEL_AUTH= N8N_OTEL_ENABLED= docker compose --env-file .env.example config >/dev/null && echo ok`. Expected: `ok`.
- [ ] **Step 5:** Archive `spikeOtelLangfu1` with the n8n MCP `archive_workflow`. Expected: it's no longer in `search_workflows`. (A permanent delete is one click in the n8n UI under Archived. Tell the user.)

### Task 2: Verify with real runs and record

**Files:**
- Modify: `tests/test-results.md` (new section "Langfuse tracing (2026-12-07)")

- [ ] **Step 1:** Record the spike evidence:
  - the test POST returned 200;
  - execution 244 produced a GENERATION "Groq Chat Model" with 87/123/210 tokens, `openai/gpt-oss-20b`, provider groq, latency 1.28 s, and empty input/output;
  - manual runs were not traced until `N8N_OTEL_TRACES_PRODUCTION_ONLY=false`.
- [ ] **Step 2:** Wait for a real module run. Use the next 09:00 Module 6b schedule (production, sends its normal Slack report), or a run the user does in the editor. Then use the Langfuse MCP `listObservations` for that time window with `type: GENERATION`. Expected: one GENERATION whose metadata `n8n.workflow.name` = the module's name and whose `usageDetails` has input/output/total > 0. The n8n execution status is `success`.
- [ ] **Step 3:** Add a row for that run to the results table (execution id, tokens, latency, input/output empty = yes). If no real run has happened yet, write "pending: first real run" and say so to the user. Don't invent a result.
