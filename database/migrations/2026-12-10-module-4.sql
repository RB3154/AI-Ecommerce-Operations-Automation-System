-- Module 4 (Abandoned Cart Recovery) migration for an EXISTING ecommerce database
-- (fresh installs get this from schema.sql + seed.sql). Safe to run more than once. Run as the admin user:
--   docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce -f /database/migrations/2026-12-10-module-4.sql
-- (Git Bash: put MSYS_NO_PATHCONV=1 in front, or the /database path is rewritten.)
\set ON_ERROR_STOP on

BEGIN;

-- Did the shopper tick "email me news and offers" (Shopify buyer_accepts_marketing)?
-- No tick = no reminder email. Default false: a cart we know nothing about is never emailed.
ALTER TABLE abandoned_carts ADD COLUMN IF NOT EXISTS accepts_marketing BOOLEAN NOT NULL DEFAULT false;

-- One row per reminder email (Module 4b). UNIQUE (cart_id, attempt_number) is the "never twice" guard:
-- a run claims a reminder by inserting its row, and a second run (or a retry) cannot insert it again.
-- status: sending = claimed, email not finished yet; sent; failed (all 3 tries failed; it still counts).
CREATE TABLE IF NOT EXISTS abandoned_cart_messages (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cart_id         BIGINT NOT NULL REFERENCES abandoned_carts (id),
  attempt_number  SMALLINT NOT NULL CHECK (attempt_number BETWEEN 1 AND 2),
  status          TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  writer          TEXT CHECK (writer IN ('ai', 'template')),   -- who wrote the opening
  subject         TEXT,
  body            TEXT,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at         TIMESTAMPTZ,
  UNIQUE (cart_id, attempt_number)
);

-- Same least-privilege rule as every other table: read, insert, update; no delete.
GRANT SELECT, INSERT, UPDATE ON abandoned_cart_messages TO ecommerce_app;
GRANT USAGE, SELECT ON SEQUENCE abandoned_cart_messages_id_seq TO ecommerce_app;

-- New timing (decided 2026-12-10): reminder 1 a day after the cart was left, reminder 2 a day later,
-- give up after 3 days, at most 50 carts per 6-hourly run. Only replaces the OLD default, so an owner's
-- own change survives.
UPDATE settings
SET value = '{"first_contact_after_hours": 24, "follow_up_after_hours": 24, "max_attempts": 2,
              "expire_after_days": 3, "max_carts_per_run": 50}',
    description = 'Abandoned-cart recovery timing (Module 4). Max 2 emails per checkout, give up after 3 days.'
WHERE key = 'abandoned_cart'
  AND value = '{"first_contact_after_hours": 1, "follow_up_after_hours": 24, "max_attempts": 2, "expire_after_days": 7}'::jsonb;

COMMIT;
