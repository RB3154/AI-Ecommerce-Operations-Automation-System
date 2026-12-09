-- Module 5 (Product Recommendations) migration for an EXISTING ecommerce database
-- (fresh installs get this from schema.sql + seed.sql). Safe to run more than once. Run as the admin user:
--   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce -f /database/migrations/2026-12-09-module-5.sql
\set ON_ERROR_STOP on

BEGIN;

-- One row per recommendation request (the "dedicated recommendation form").
-- external_request_id is the form's own id: UNIQUE, so a resent request is never processed twice.
-- session_id + customer_id decide who "owns" a request (a stored reply is only returned to its owner).
CREATE TABLE IF NOT EXISTS recommendation_requests (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  external_request_id      TEXT NOT NULL UNIQUE,
  session_id               TEXT NOT NULL,
  customer_id              BIGINT REFERENCES customers (id) ON DELETE SET NULL,   -- NULL = guest
  customer_message         TEXT NOT NULL,
  form_fields              JSONB NOT NULL DEFAULT '{}'::jsonb,   -- optional category / budget_max from the form
  preferences              JSONB,                                -- cleaned preferences (after the code check)
  candidate_product_ids    BIGINT[],                             -- products.id that passed the rules
  recommended_product_ids  BIGINT[],                             -- products.id shown to the customer
  reply                    JSONB,                                -- the response body sent back
  status                   TEXT NOT NULL DEFAULT 'received'
                             CHECK (status IN ('received', 'answered', 'no_match', 'fallback', 'failed')),
  problems                 JSONB NOT NULL DEFAULT '[]'::jsonb,   -- what the checks rejected or replaced
  context                  JSONB NOT NULL DEFAULT '{}'::jsonb,   -- run notes, e.g. reprocessed_at
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recommendation_requests_customer_idx ON recommendation_requests (customer_id);
CREATE INDEX IF NOT EXISTS recommendation_requests_created_idx  ON recommendation_requests (created_at);

DROP TRIGGER IF EXISTS recommendation_requests_updated_at ON recommendation_requests;
CREATE TRIGGER recommendation_requests_updated_at BEFORE UPDATE ON recommendation_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Same least-privilege rule as every other table: read, insert, update; no delete.
GRANT SELECT, INSERT, UPDATE ON recommendation_requests TO ecommerce_app;
GRANT USAGE, SELECT ON SEQUENCE recommendation_requests_id_seq TO ecommerce_app;

-- Near-miss budget rule and the candidate cap. DO NOTHING: a value already changed by the owner survives a re-run.
INSERT INTO settings (key, value, description) VALUES
  ('recommendations', '{"over_budget_percent": 10, "max_over_budget_picks": 1, "max_candidates": 500}',
   'Product recommendations (Module 5): up to this % over the customer''s budget, at most this many such picks (always labelled), and at most this many products passed to ranking')
ON CONFLICT (key) DO NOTHING;

COMMIT;
