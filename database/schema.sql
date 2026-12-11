-- =============================================================================
-- AI E-commerce Operations Automation System: business database schema
-- Database: ecommerce (PostgreSQL 16)
--
-- Design notes
--  * Every external ID (Shopify order/customer/product/checkout) is UNIQUE, so the
--    same webhook delivered twice cannot create a second row. Workflows write with
--    INSERT ... ON CONFLICT DO NOTHING / DO UPDATE.
--  * processed_events records every incoming event ID: the general idempotency guard.
--  * is_simulated marks rows created in mock mode, so simulated data is never
--    mistaken for real Shopify activity.
--  * Raw external payloads are kept in JSONB columns (order_data, product_data, ...).
-- =============================================================================

BEGIN;

-- Keeps updated_at current on every UPDATE
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- settings: configurable business rules (thresholds, return window, ...)
-- -----------------------------------------------------------------------------
CREATE TABLE settings (
  key          TEXT PRIMARY KEY,
  value        JSONB NOT NULL,
  description  TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 1. customers
-- -----------------------------------------------------------------------------
CREATE TABLE customers (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shopify_customer_id  BIGINT UNIQUE,              -- NULL for guests not in Shopify
  name                 TEXT NOT NULL,
  email                TEXT NOT NULL,
  phone                TEXT,
  is_simulated         BOOLEAN NOT NULL DEFAULT false,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX customers_email_uq ON customers (lower(email));

-- -----------------------------------------------------------------------------
-- 3. products (created before orders so other tables can reference it)
-- -----------------------------------------------------------------------------
CREATE TABLE products (
  id                         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shopify_product_id         BIGINT NOT NULL UNIQUE,
  shopify_variant_id         BIGINT UNIQUE,
  shopify_inventory_item_id  BIGINT UNIQUE,         -- inventory webhooks identify stock by this ID
  sku                        TEXT UNIQUE,
  title                      TEXT NOT NULL,
  description                TEXT,
  category                   TEXT,
  price                      NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  currency                   CHAR(3) NOT NULL DEFAULT 'INR',
  inventory_quantity         INTEGER NOT NULL DEFAULT 0,   -- may go negative if Shopify oversells
  low_stock_threshold        INTEGER CHECK (low_stock_threshold >= 0),  -- NULL = use settings default
  status                     TEXT NOT NULL DEFAULT 'active'
                               CHECK (status IN ('active', 'draft', 'archived')),
  product_url                TEXT,
  product_data               JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_simulated               BOOLEAN NOT NULL DEFAULT false,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX products_category_idx ON products (category);
CREATE INDEX products_price_idx    ON products (price);

-- -----------------------------------------------------------------------------
-- 2. orders
-- -----------------------------------------------------------------------------
CREATE TABLE orders (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shopify_order_id    BIGINT NOT NULL UNIQUE,
  order_number        TEXT,
  customer_id         BIGINT REFERENCES customers (id) ON DELETE SET NULL,
  total_amount        NUMERIC(12,2) NOT NULL CHECK (total_amount >= 0),
  currency            CHAR(3) NOT NULL DEFAULT 'INR',
  payment_status      TEXT NOT NULL
                        CHECK (payment_status IN ('pending', 'authorized', 'partially_paid', 'paid',
                                                  'partially_refunded', 'refunded', 'voided')),
  fulfillment_status  TEXT NOT NULL DEFAULT 'unfulfilled'
                        CHECK (fulfillment_status IN ('unfulfilled', 'partial', 'fulfilled', 'restocked')),
  order_data          JSONB NOT NULL DEFAULT '{}'::jsonb,   -- raw Shopify order payload
  is_simulated        BOOLEAN NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),   -- when the order was placed
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX orders_customer_idx   ON orders (customer_id);
CREATE INDEX orders_created_at_idx ON orders (created_at);
CREATE INDEX orders_number_idx     ON orders (order_number);

-- -----------------------------------------------------------------------------
-- 4. support_conversations
-- -----------------------------------------------------------------------------
CREATE TABLE support_conversations (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id           TEXT NOT NULL,                  -- groups messages into one conversation
  external_message_id  TEXT UNIQUE,                    -- idempotency for re-delivered messages
  customer_id          BIGINT REFERENCES customers (id) ON DELETE SET NULL,
  channel              TEXT NOT NULL CHECK (channel IN ('form', 'webhook', 'email')),
  customer_message     TEXT NOT NULL,
  detected_intent      TEXT CHECK (detected_intent IN ('order_inquiry', 'product_inquiry', 'return_inquiry',
                                                       'refund_inquiry', 'shipping_inquiry',
                                                       'general_inquiry', 'complaint')),
  intent_confidence    NUMERIC(3,2) CHECK (intent_confidence BETWEEN 0 AND 1),
  ai_response          TEXT,
  conversation_status  TEXT NOT NULL DEFAULT 'received'
                         CHECK (conversation_status IN ('received', 'answered', 'escalated', 'failed')),
  escalation_reason    TEXT,
  context              JSONB NOT NULL DEFAULT '{}'::jsonb,  -- retrieved facts the answer was based on
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX support_session_idx  ON support_conversations (session_id, created_at);
CREATE INDEX support_customer_idx ON support_conversations (customer_id);
CREATE INDEX support_created_idx  ON support_conversations (created_at);

-- -----------------------------------------------------------------------------
-- 5. return_requests
-- -----------------------------------------------------------------------------
CREATE TABLE return_requests (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_reference     TEXT NOT NULL UNIQUE,          -- idempotency key from the submission
  order_id              BIGINT NOT NULL REFERENCES orders (id),
  customer_id           BIGINT REFERENCES customers (id) ON DELETE SET NULL,
  product_id            BIGINT REFERENCES products (id),
  return_reason         TEXT NOT NULL,                 -- customer's own words
  reason_category       TEXT CHECK (reason_category IN ('damaged', 'incorrect_product', 'not_as_described',
                                                        'changed_mind', 'other')),  -- AI classification
  requested_resolution  TEXT CHECK (requested_resolution IN ('refund', 'exchange', 'store_credit')),
  additional_info       TEXT,
  eligibility_status    TEXT NOT NULL DEFAULT 'pending_verification'
                          CHECK (eligibility_status IN ('pending_verification', 'eligible_for_review',
                                                        'ineligible', 'needs_human_review')),
  eligibility_notes     TEXT,                          -- which rule passed or failed
  approval_status       TEXT NOT NULL DEFAULT 'not_requested'
                          CHECK (approval_status IN ('not_requested', 'pending', 'approved', 'rejected')),
  refund_status         TEXT NOT NULL DEFAULT 'not_started'
                          CHECK (refund_status IN ('not_started', 'processing', 'refunded', 'simulated', 'failed')),
  refund_amount         NUMERIC(12,2) CHECK (refund_amount >= 0),  -- calculated by code, never by the AI
  refund_reference      TEXT UNIQUE,                   -- Shopify refund ID (or SIM-... in mock mode)
  is_simulated          BOOLEAN NOT NULL DEFAULT false,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Only one active (not rejected or ineligible) request per order line
CREATE UNIQUE INDEX return_requests_active_uq
  ON return_requests (order_id, product_id)
  WHERE approval_status <> 'rejected' AND eligibility_status <> 'ineligible';
CREATE INDEX return_requests_created_idx ON return_requests (created_at);

-- -----------------------------------------------------------------------------
-- refund_approvals: audit record of the human decision (one per request)
-- -----------------------------------------------------------------------------
CREATE TABLE refund_approvals (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_request_id  BIGINT NOT NULL UNIQUE REFERENCES return_requests (id),
  decision           TEXT NOT NULL CHECK (decision IN ('approved', 'rejected')),
  decided_by         TEXT NOT NULL,                    -- who clicked approve or reject
  approved_amount    NUMERIC(12,2) CHECK (approved_amount >= 0),
  notes              TEXT,
  decided_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (decision = 'rejected' OR approved_amount IS NOT NULL)
);

-- -----------------------------------------------------------------------------
-- refund_decision_links: one-time Approve/Reject link per request (Module 3b)
-- Only the SHA-256 of the token is stored; used_at makes the link work exactly once.
-- -----------------------------------------------------------------------------
CREATE TABLE refund_decision_links (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_request_id  BIGINT NOT NULL UNIQUE REFERENCES return_requests (id),
  token_hash         TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at         TIMESTAMPTZ NOT NULL,
  used_at            TIMESTAMPTZ,                     -- NULL = not used yet
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 6. abandoned_carts
-- -----------------------------------------------------------------------------
CREATE TABLE abandoned_carts (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checkout_id         BIGINT NOT NULL UNIQUE,          -- Shopify checkout ID
  customer_id         BIGINT REFERENCES customers (id) ON DELETE SET NULL,
  cart_value          NUMERIC(12,2) NOT NULL CHECK (cart_value >= 0),
  currency            CHAR(3) NOT NULL DEFAULT 'INR',
  cart_items          JSONB NOT NULL DEFAULT '[]'::jsonb,
  recovery_url        TEXT,
  recovery_status     TEXT NOT NULL DEFAULT 'pending'
                        CHECK (recovery_status IN ('pending', 'contacted', 'recovered', 'exhausted',
                                                   'cancelled', 'failed')),
  recovery_attempts   INTEGER NOT NULL DEFAULT 0 CHECK (recovery_attempts >= 0),
  last_contacted_at   TIMESTAMPTZ,
  next_follow_up_at   TIMESTAMPTZ,
  recovered_order_id  BIGINT REFERENCES orders (id),
  checkout_data       JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_simulated        BOOLEAN NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),  -- when the checkout was abandoned
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepts_marketing   BOOLEAN NOT NULL DEFAULT false       -- Shopify buyer_accepts_marketing; false = never emailed
);
CREATE INDEX abandoned_carts_status_idx ON abandoned_carts (recovery_status, next_follow_up_at);

-- One row per reminder email (Module 4b). UNIQUE (cart_id, attempt_number) = a reminder is never sent twice.
CREATE TABLE abandoned_cart_messages (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cart_id         BIGINT NOT NULL REFERENCES abandoned_carts (id),
  attempt_number  SMALLINT NOT NULL CHECK (attempt_number BETWEEN 1 AND 2),
  status          TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  writer          TEXT CHECK (writer IN ('ai', 'template')),
  subject         TEXT,
  body            TEXT,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at         TIMESTAMPTZ,
  UNIQUE (cart_id, attempt_number)
);

-- -----------------------------------------------------------------------------
-- 7. inventory_logs
-- -----------------------------------------------------------------------------
CREATE TABLE inventory_logs (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id         BIGINT NOT NULL REFERENCES products (id),
  previous_quantity  INTEGER,                          -- NULL for the first snapshot
  current_quantity   INTEGER NOT NULL,
  inventory_status   TEXT NOT NULL CHECK (inventory_status IN ('in_stock', 'low_stock', 'out_of_stock')),
  threshold_used     INTEGER,
  source             TEXT NOT NULL CHECK (source IN ('webhook', 'scheduled_check', 'order', 'seed', 'manual')),
  source_event_id    TEXT UNIQUE,                      -- idempotency for inventory webhooks
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX inventory_logs_product_idx ON inventory_logs (product_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 8. automation_logs: one row per workflow outcome (success, failure, duplicate)
-- -----------------------------------------------------------------------------
CREATE TABLE automation_logs (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workflow_name        TEXT NOT NULL,
  execution_reference  TEXT,                           -- n8n execution ID
  event_type           TEXT NOT NULL,
  execution_status     TEXT NOT NULL
                         CHECK (execution_status IN ('started', 'success', 'failed',
                                                     'skipped_duplicate', 'partial')),
  error_message        TEXT,
  details              JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX automation_logs_workflow_idx ON automation_logs (workflow_name, created_at DESC);
CREATE INDEX automation_logs_failed_idx   ON automation_logs (created_at DESC) WHERE execution_status = 'failed';

-- -----------------------------------------------------------------------------
-- processed_events: general idempotency guard for every incoming event
-- -----------------------------------------------------------------------------
CREATE TABLE processed_events (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source             TEXT NOT NULL,                    -- 'shopify', 'support_form', 'returns_form', ...
  event_type         TEXT NOT NULL,                    -- e.g. 'orders/create'
  event_id           TEXT NOT NULL,                    -- e.g. the X-Shopify-Webhook-Id header
  status             TEXT NOT NULL DEFAULT 'processing'
                       CHECK (status IN ('processing', 'completed', 'failed')),
  received_count     INTEGER NOT NULL DEFAULT 1,       -- >1 means duplicates arrived
  error_message      TEXT,
  first_received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at       TIMESTAMPTZ,
  execution_reference TEXT,                            -- n8n run that claimed it (Phase 5 error handler)
  UNIQUE (source, event_id)
);
-- SUB · Error Handler releases a crashed run's ticket by its run number.
CREATE INDEX processed_events_processing_exec_idx
  ON processed_events (execution_reference) WHERE status = 'processing';

-- -----------------------------------------------------------------------------
-- reports: historical business reports (Module 7)
-- -----------------------------------------------------------------------------
CREATE TABLE reports (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_type   TEXT NOT NULL CHECK (report_type IN ('daily', 'weekly')),
  period_start  TIMESTAMPTZ NOT NULL,
  period_end    TIMESTAMPTZ NOT NULL,
  metrics       JSONB NOT NULL,                        -- every number, calculated by SQL
  ai_summary    TEXT,                                  -- AI explanation (words only)
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (report_type, period_start),
  CHECK (period_end > period_start)
);

-- Approved knowledge for the support assistant (Module 2): store policies and FAQ.
-- Source of truth: ai/knowledge-base/*.md -> scripts/build-knowledge-json.js -> mock-data/knowledge-documents.json.
-- Workflow 2a turns these (plus product descriptions) into vectors in the Qdrant collection support_kb.
CREATE TABLE knowledge_documents (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z]+(-[a-z]+)*$'),
  category    TEXT NOT NULL,
  title       TEXT NOT NULL,
  content     TEXT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- recommendation_requests (Module 5): one row per product-recommendation request
-- external_request_id = the form's own id (UNIQUE: a resent request is never processed twice).
-- session_id + customer_id decide who "owns" a request (a stored reply is only returned to its owner).
-- -----------------------------------------------------------------------------
CREATE TABLE recommendation_requests (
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
CREATE INDEX recommendation_requests_customer_idx ON recommendation_requests (customer_id);
CREATE INDEX recommendation_requests_created_idx  ON recommendation_requests (created_at);

-- -----------------------------------------------------------------------------
-- Stock-status rule: ONE definition used by seed data, workflows and reports.
-- qty <= 0 -> out_of_stock, qty <= threshold -> low_stock, otherwise in_stock
-- -----------------------------------------------------------------------------
CREATE FUNCTION inventory_status_for(qty INTEGER, threshold INTEGER) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN qty <= 0         THEN 'out_of_stock'
           WHEN qty <= threshold THEN 'low_stock'
           ELSE 'in_stock'
         END
$$;

-- Each product's effective threshold (its own, or the store default) and current status
CREATE VIEW product_stock_status AS
SELECT p.id,
       p.shopify_product_id,
       p.sku,
       p.title,
       p.category,
       p.inventory_quantity,
       t.threshold                                         AS effective_threshold,
       inventory_status_for(p.inventory_quantity, t.threshold) AS inventory_status
FROM products p
CROSS JOIN LATERAL (
  SELECT COALESCE(p.low_stock_threshold,
                  (SELECT (value #>> '{}')::int FROM settings WHERE key = 'default_low_stock_threshold'),
                  10) AS threshold
) t
WHERE p.status = 'active';

-- updated_at triggers
CREATE TRIGGER settings_updated_at        BEFORE UPDATE ON settings        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER customers_updated_at       BEFORE UPDATE ON customers       FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER products_updated_at        BEFORE UPDATE ON products        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER orders_updated_at          BEFORE UPDATE ON orders          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER return_requests_updated_at BEFORE UPDATE ON return_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER abandoned_carts_updated_at BEFORE UPDATE ON abandoned_carts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER knowledge_documents_updated_at BEFORE UPDATE ON knowledge_documents FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER recommendation_requests_updated_at BEFORE UPDATE ON recommendation_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
