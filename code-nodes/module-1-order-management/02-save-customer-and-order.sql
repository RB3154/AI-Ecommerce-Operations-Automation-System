-- Module 1 · Order Management, Stage 3
-- n8n node: "Save customer + order" (Postgres node, Operation: Execute Query)
-- Options → Query Parameters (expression):  [ $json.order ]
-- (Shown WITHOUT its double curly braces on purpose: n8n evaluates curly-brace expressions even inside SQL comments.
--  Type the braces around this list in the Query Parameters box.)
--   → the whole cleaned order object from "Validate & normalise order" arrives here as $1 (JSON)
--
-- ONE statement = one transaction: find-or-create the customer, then insert the order.
-- shopify_order_id is UNIQUE, so a second copy of the same order inserts nothing (is_new_order = false).

WITH input AS (SELECT $1::jsonb AS o),
c_in AS (
  SELECT NULLIF(o #>> '{customer,shopify_customer_id}', '')::bigint AS scid,
         o #>> '{customer,name}'          AS name,
         lower(o #>> '{customer,email}')  AS email,
         o #>> '{customer,phone}'         AS phone,
         (o ->> 'is_simulated')::boolean  AS sim
  FROM input
),
existing AS (                      -- match by Shopify customer ID first, then by email
  SELECT c.id
  FROM customers c, c_in
  WHERE (c_in.scid IS NOT NULL AND c.shopify_customer_id = c_in.scid)
     OR lower(c.email) = c_in.email
  ORDER BY (c.shopify_customer_id IS NOT DISTINCT FROM c_in.scid) DESC
  LIMIT 1
),
updated_customer AS (
  UPDATE customers c
     SET name  = c_in.name,
         phone = COALESCE(c_in.phone, c.phone),
         shopify_customer_id = COALESCE(c.shopify_customer_id, c_in.scid)
    FROM c_in, existing
   WHERE c.id = existing.id
  RETURNING c.id
),
new_customer AS (
  INSERT INTO customers (shopify_customer_id, name, email, phone, is_simulated)
  SELECT scid, name, email, phone, sim FROM c_in
  WHERE NOT EXISTS (SELECT 1 FROM existing)
  RETURNING id
),
customer AS (
  SELECT id FROM updated_customer UNION ALL SELECT id FROM new_customer
),
new_order AS (
  INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, currency,
                      payment_status, fulfillment_status, order_data, is_simulated, created_at)
  SELECT (o ->> 'shopify_order_id')::bigint,
         o ->> 'order_number',
         (SELECT id FROM customer LIMIT 1),
         (o ->> 'total_amount')::numeric,
         o ->> 'currency',
         o ->> 'payment_status',
         o ->> 'fulfillment_status',
         o -> 'order_data',
         (o ->> 'is_simulated')::boolean,
         (o ->> 'placed_at')::timestamptz
  FROM input
  ON CONFLICT (shopify_order_id) DO NOTHING
  RETURNING id
)
SELECT (SELECT id FROM new_order)               AS order_db_id,
       (SELECT id FROM customer LIMIT 1)        AS customer_db_id,
       EXISTS (SELECT 1 FROM new_order)         AS is_new_order,
       EXISTS (SELECT 1 FROM new_customer)      AS is_new_customer,
       (SELECT value FROM settings WHERE key = 'store')       AS store,
       (SELECT value FROM settings WHERE key = 'order_rules') AS order_rules;
