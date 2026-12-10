-- =============================================================================
-- Seed data for MOCK MODE.
-- The data itself lives in /mock-data/*.json (the single source of truth); this
-- file only loads it. Every seeded row is marked is_simulated = true.
-- Timestamps are relative to "now" (hours_ago), so reports always have recent data.
-- =============================================================================
\set ON_ERROR_STOP on
\set customers_json `cat /mock-data/customers.json`
\set products_json  `cat /mock-data/products.json`
\set orders_json    `cat /mock-data/orders.json`
\set checkouts_json `cat /mock-data/abandoned-checkouts.json`
\set returns_json   `cat /mock-data/return-requests.json`
\set support_json   `cat /mock-data/support-history.json`
\set kb_json        `cat /mock-data/knowledge-documents.json`

BEGIN;

CREATE TEMP TABLE seed_input (name TEXT PRIMARY KEY, data JSONB NOT NULL) ON COMMIT DROP;
INSERT INTO seed_input VALUES
  ('customers',           :'customers_json'),
  ('products',            :'products_json'),
  ('orders',              :'orders_json'),
  ('abandoned-checkouts', :'checkouts_json'),
  ('return-requests',     :'returns_json'),
  ('support-history',     :'support_json'),
  ('knowledge-documents', :'kb_json');

-- ---------------------------------------------------------------- settings
INSERT INTO settings (key, value, description) VALUES
  ('store', '{"name": "Stride & Sound (Demo Store)", "currency": "INR",
              "base_url": "https://mock-store.local", "support_email": "support@mock-store.local"}',
   'Store identity used in customer messages and product links'),
  ('default_low_stock_threshold', '10',
   'Low-stock threshold for products that have no threshold of their own'),
  ('return_window_days', '30',
   'Returns are accepted up to this many days after the order date'),
  ('abandoned_cart', '{"first_contact_after_hours": 24, "follow_up_after_hours": 24,
                       "max_attempts": 2, "expire_after_days": 3, "max_carts_per_run": 50}',
   'Abandoned-cart recovery timing (Module 4). Max 2 emails per checkout, give up after 3 days.'),
  ('refund_policy', '{"auto_refund": false, "requires_human_approval": true}',
   'Refunds are never issued automatically'),
  ('order_rules', '{"high_value_threshold": 10000}',
   'Orders at or above this total are flagged as high value in Slack (Module 1)'),
  ('reporting', '{"owner_email": "owner@mock-store.local"}',
   'Who receives the daily and weekly business report (Module 7)'),
  ('recommendations', '{"over_budget_percent": 10, "max_over_budget_picks": 1, "max_candidates": 500}',
   'Product recommendations (Module 5): up to this % over the customer''s budget, at most this many such picks (always labelled), and at most this many products passed to ranking'),
  ('returns', '{"link_expiry_days": 7, "decision_base_url": "http://localhost:5679"}',
   'Returns (Module 3): Approve/Reject links expire after this many days; the links point at this n8n address');

-- --------------------------------------------------------------- customers
INSERT INTO customers (shopify_customer_id, name, email, phone, is_simulated)
SELECT c.shopify_customer_id, c.first_name || ' ' || c.last_name, c.email, c.phone, true
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'customers'))
     AS c(shopify_customer_id BIGINT, first_name TEXT, last_name TEXT, email TEXT, phone TEXT);

-- ---------------------------------------------------------------- products
INSERT INTO products (shopify_product_id, shopify_variant_id, shopify_inventory_item_id, sku, title,
                      description, category, price, inventory_quantity, low_stock_threshold,
                      product_url, product_data, is_simulated)
SELECT p.shopify_product_id, p.shopify_variant_id, p.shopify_inventory_item_id, p.sku, p.title,
       p.description, p.category, p.price, p.inventory_quantity, p.low_stock_threshold,
       (SELECT value ->> 'base_url' FROM settings WHERE key = 'store') || '/products/' || p.handle,
       jsonb_build_object('handle', p.handle, 'tags', p.tags, 'specs', p.specs),
       true
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'products'))
     AS p(shopify_product_id BIGINT, shopify_variant_id BIGINT, shopify_inventory_item_id BIGINT,
          sku TEXT, title TEXT, handle TEXT, category TEXT, price NUMERIC, inventory_quantity INT,
          low_stock_threshold INT, description TEXT, tags JSONB, specs JSONB);

-- ------------------------------------------------------------------ orders
-- total_amount is CALCULATED from the line items (quantity x price), never typed by hand
INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, currency,
                    payment_status, fulfillment_status, order_data, is_simulated, created_at, updated_at)
SELECT o.shopify_order_id,
       o.order_number,
       c.id,
       (SELECT SUM((li ->> 'quantity')::int * (li ->> 'price')::numeric)
          FROM jsonb_array_elements(o.line_items) li),
       'INR',
       o.financial_status,
       COALESCE(o.fulfillment_status, 'unfulfilled'),   -- Shopify sends null for unfulfilled
       jsonb_build_object('id', o.shopify_order_id, 'order_number', o.order_number,
                          'financial_status', o.financial_status,
                          'fulfillment_status', o.fulfillment_status,
                          'line_items', o.line_items, 'shipping_address', o.shipping_address,
                          'scenario', o.scenario),
       true,
       now() - make_interval(hours => o.hours_ago),
       now() - make_interval(hours => o.hours_ago)
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'orders'))
     AS o(shopify_order_id BIGINT, order_number TEXT, customer_id BIGINT, hours_ago INT,
          financial_status TEXT, fulfillment_status TEXT, line_items JSONB,
          shipping_address JSONB, scenario TEXT)
-- LEFT JOIN: a guest order (customer_id null) is kept, with no customer
LEFT JOIN customers c ON c.shopify_customer_id = o.customer_id;

-- --------------------------------------------------------- abandoned carts
INSERT INTO abandoned_carts (checkout_id, customer_id, cart_value, currency, cart_items, recovery_url,
                             recovery_status, recovery_attempts, last_contacted_at, next_follow_up_at,
                             checkout_data, is_simulated, created_at, updated_at, accepts_marketing)
SELECT a.checkout_id,
       c.id,
       (SELECT SUM((li ->> 'quantity')::int * (li ->> 'price')::numeric)
          FROM jsonb_array_elements(a.line_items) li),
       'INR',
       a.line_items,
       (SELECT value ->> 'base_url' FROM settings WHERE key = 'store') || '/checkouts/recover/' || a.token,
       a.recovery_status,
       a.recovery_attempts,
       now() - make_interval(hours => a.last_contacted_hours_ago),
       CASE WHEN a.last_contacted_hours_ago IS NULL
            THEN now() - make_interval(hours => a.hours_ago)
                 + make_interval(hours => (cfg.value ->> 'first_contact_after_hours')::int)
            ELSE now() - make_interval(hours => a.last_contacted_hours_ago)
                 + make_interval(hours => (cfg.value ->> 'follow_up_after_hours')::int)
       END,
       jsonb_build_object('id', a.checkout_id, 'token', a.token, 'line_items', a.line_items,
                          'scenario', a.scenario),
       true,
       now() - make_interval(hours => a.hours_ago),
       now() - make_interval(hours => a.hours_ago),
       true   -- the demo shoppers ticked "email me"
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'abandoned-checkouts'))
     AS a(checkout_id BIGINT, token TEXT, customer_id BIGINT, hours_ago INT, recovery_status TEXT,
          recovery_attempts INT, last_contacted_hours_ago INT, line_items JSONB, scenario TEXT)
JOIN customers c ON c.shopify_customer_id = a.customer_id
CROSS JOIN (SELECT value FROM settings WHERE key = 'abandoned_cart') cfg;

-- --------------------------------------------------------- return requests
-- order, customer and product are looked up from the seeded rows; refund_amount may be null on purpose
INSERT INTO return_requests (request_reference, order_id, customer_id, product_id, return_reason,
                             reason_category, requested_resolution, additional_info, eligibility_status,
                             approval_status, refund_status, refund_amount, is_simulated, created_at, updated_at)
SELECT r.request_reference, o.id, o.customer_id, p.id, r.return_reason,
       r.reason_category, r.requested_resolution, r.scenario, r.eligibility_status,
       r.approval_status, r.refund_status, r.refund_amount, true,
       now() - make_interval(hours => r.hours_ago),
       now() - make_interval(hours => r.hours_ago)
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'return-requests'))
     AS r(request_reference TEXT, shopify_order_id BIGINT, sku TEXT, return_reason TEXT, reason_category TEXT,
          requested_resolution TEXT, eligibility_status TEXT, approval_status TEXT, refund_status TEXT,
          refund_amount NUMERIC, hours_ago INT, scenario TEXT)
JOIN orders o   ON o.shopify_order_id = r.shopify_order_id
JOIN products p ON p.sku = r.sku;

-- ---------------------------------------------------- support history
-- past support conversations, so the report has support numbers before Phase 3 exists
INSERT INTO support_conversations (session_id, customer_id, channel, customer_message, detected_intent,
                                   conversation_status, escalation_reason, context, created_at)
SELECT h.session_id, c.id, h.channel, h.customer_message, h.detected_intent,
       h.conversation_status, h.escalation_reason, '{"is_simulated": true}'::jsonb,
       now() - make_interval(hours => h.hours_ago)
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'support-history'))
     AS h(session_id TEXT, customer_id BIGINT, channel TEXT, customer_message TEXT, detected_intent TEXT,
          conversation_status TEXT, escalation_reason TEXT, hours_ago INT)
LEFT JOIN customers c ON c.shopify_customer_id = h.customer_id;

-- ------------------------------------------- knowledge base documents (Module 2)
INSERT INTO knowledge_documents (slug, category, title, content)
SELECT k.slug, k.category, k.title, k.content
FROM jsonb_to_recordset((SELECT data FROM seed_input WHERE name = 'knowledge-documents'))
     AS k(slug TEXT, category TEXT, title TEXT, content TEXT);

-- ------------------------------------------- initial inventory snapshot
INSERT INTO inventory_logs (product_id, previous_quantity, current_quantity, inventory_status,
                            threshold_used, source)
SELECT id, NULL, inventory_quantity, inventory_status, effective_threshold, 'seed'
FROM product_stock_status;

INSERT INTO automation_logs (workflow_name, event_type, execution_status, details)
VALUES ('database-seed', 'seed', 'success', '{"mode": "mock", "note": "Initial mock data loaded"}');

-- ------------------------------------------------------- sanity check
-- Fail loudly if any JSON record was silently dropped (e.g. an unknown customer ID)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT s.name, jsonb_array_length(s.data) AS expected,
           CASE s.name
             WHEN 'customers'           THEN (SELECT count(*) FROM customers)
             WHEN 'products'            THEN (SELECT count(*) FROM products)
             WHEN 'orders'              THEN (SELECT count(*) FROM orders)
             WHEN 'abandoned-checkouts' THEN (SELECT count(*) FROM abandoned_carts)
             WHEN 'return-requests'     THEN (SELECT count(*) FROM return_requests)
             WHEN 'support-history'     THEN (SELECT count(*) FROM support_conversations)
             WHEN 'knowledge-documents' THEN (SELECT count(*) FROM knowledge_documents)
           END AS loaded
    FROM seed_input s
  LOOP
    IF r.expected <> r.loaded THEN
      RAISE EXCEPTION 'Seed mismatch for %: % in JSON, % loaded', r.name, r.expected, r.loaded;
    END IF;
    RAISE NOTICE 'seeded %: % rows', r.name, r.loaded;
  END LOOP;
END $$;

COMMIT;
