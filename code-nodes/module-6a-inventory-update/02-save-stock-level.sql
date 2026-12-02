-- Module 6a · Inventory Update, Stage 2
-- n8n node: "Save stock level" (Postgres node, Operation: Execute Query, credential: Ecommerce DB)
-- Options → Query Parameters (expression):
--   [ $json.update.inventory_item_id, $json.update.available, $json.guard.webhook_id ]
-- (Shown WITHOUT its double curly braces on purpose: n8n evaluates curly-brace expressions even inside SQL comments.
--  Type the braces around this list in the Query Parameters box.)
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)"
--
-- ONE statement = one transaction:
--   1. find the product by its Shopify inventory_item_id and remember the OLD quantity
--   2. set the new quantity on the product
--   3. write one inventory_logs row (old → new, status, threshold used)
-- The status uses the database's own rule, inventory_status_for(), the same one the seed data and
-- reports use: qty <= 0 → out_of_stock, qty <= threshold → low_stock, otherwise in_stock.
-- Always returns exactly ONE row; product_found = false when no product has that inventory_item_id.

WITH args AS (
  SELECT $1::bigint AS item_id, $2::int AS qty, $3::text AS event_id
),
prod AS (
  SELECT p.id, p.title, p.sku,
         p.inventory_quantity AS previous_quantity,
         COALESCE(p.low_stock_threshold,
                  (SELECT (value #>> '{}')::int FROM settings WHERE key = 'default_low_stock_threshold'),
                  10) AS threshold
  FROM products p, args
  WHERE p.shopify_inventory_item_id = args.item_id
),
upd AS (
  UPDATE products p
     SET inventory_quantity = args.qty
    FROM args, prod
   WHERE p.id = prod.id
  RETURNING p.id
),
logged AS (
  INSERT INTO inventory_logs (product_id, previous_quantity, current_quantity, inventory_status,
                              threshold_used, source, source_event_id)
  SELECT prod.id, prod.previous_quantity, args.qty, inventory_status_for(args.qty, prod.threshold),
         prod.threshold, 'webhook', args.event_id
  FROM prod, args
  ON CONFLICT (source_event_id) DO NOTHING
  RETURNING id
)
SELECT prod.id IS NOT NULL                                      AS product_found,
       args.item_id::text                                       AS inventory_item_id,
       prod.id                                                  AS product_id,
       prod.title,
       prod.sku,
       prod.previous_quantity,
       args.qty                                                 AS current_quantity,
       prod.threshold,
       CASE WHEN prod.id IS NOT NULL
            THEN inventory_status_for(prod.previous_quantity, prod.threshold) END AS previous_status,
       CASE WHEN prod.id IS NOT NULL
            THEN inventory_status_for(args.qty, prod.threshold) END       AS current_status,
       (SELECT id FROM logged)                                  AS inventory_log_id
FROM args
LEFT JOIN prod ON true;
