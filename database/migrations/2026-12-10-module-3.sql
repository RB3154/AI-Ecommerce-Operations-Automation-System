-- Module 3 (Returns and Refunds) migration for an EXISTING ecommerce database
-- (fresh installs get this from schema.sql + seed.sql). Safe to run more than once. Run as the admin user:
--   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce -f /database/migrations/2026-12-10-module-3.sql
\set ON_ERROR_STOP on

BEGIN;

-- One-time Approve/Reject link per return request (Module 3b).
-- Only the SHA-256 of the token is stored: someone who can read this table still cannot approve anything.
-- used_at is set by the same statement that records the decision, so a link works exactly once.
CREATE TABLE IF NOT EXISTS refund_decision_links (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_request_id  BIGINT NOT NULL UNIQUE REFERENCES return_requests (id),
  token_hash         TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at         TIMESTAMPTZ NOT NULL,
  used_at            TIMESTAMPTZ,                     -- NULL = not used yet
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Same least-privilege rule as every other table: read, insert, update; no delete.
GRANT SELECT, INSERT, UPDATE ON refund_decision_links TO ecommerce_app;
GRANT USAGE, SELECT ON SEQUENCE refund_decision_links_id_seq TO ecommerce_app;

-- How long a link works, and the address the Slack links point at. DO NOTHING: an owner's change survives a re-run.
INSERT INTO settings (key, value, description) VALUES
  ('returns', '{"link_expiry_days": 7, "decision_base_url": "http://localhost:5679"}',
   'Returns (Module 3): Approve/Reject links expire after this many days; the links point at this n8n address')
ON CONFLICT (key) DO NOTHING;

COMMIT;
