-- Phase 5 (central error workflow) migration for an EXISTING ecommerce database
-- (fresh installs get this from schema.sql). Safe to run more than once. Run as the admin user:
--   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce -f /database/migrations/2026-12-10-phase-5-error-handler.sql
-- (Git Bash: put MSYS_NO_PATHCONV=1 in front, or the /database path is rewritten.)
\set ON_ERROR_STOP on

BEGIN;

-- Which n8n run claimed this delivery (the CALLING workflow's execution id, passed to the Guard).
-- When that run crashes, SUB · Error Handler releases exactly this ticket (processing -> failed),
-- so the Guard lets Shopify's retry through. Older rows stay NULL.
ALTER TABLE processed_events ADD COLUMN IF NOT EXISTS execution_reference TEXT;

-- Only tickets still being worked on are ever looked up by run number.
CREATE INDEX IF NOT EXISTS processed_events_processing_exec_idx
  ON processed_events (execution_reference) WHERE status = 'processing';

COMMIT;
