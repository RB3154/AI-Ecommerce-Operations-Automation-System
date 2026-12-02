-- Module 6b · Daily Inventory Report, Stage 1
-- n8n node: "Get inventory snapshot" (Postgres node, Operation: Execute Query, credential: Ecommerce DB)
-- No query parameters.
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)"
--
-- EVERY number in the daily report comes from this one query (the AI only gets to write words).
-- Returns ONE row with ONE column, "report" (JSON):
--   totals        how many active products are in stock / low / out, and units on hand
--   out_of_stock  products at 0 or below
--   low_stock     products at or below their threshold, most urgent first
--   watch         products still in stock that would run out within 14 days at the last 7 days' sales pace
--   changes       products whose stock changed in the last 24 hours (from inventory_logs, not the seed)
-- Status rule: the product_stock_status view, the same rule Module 6a and the seed data use.
-- Sales pace: units in orders from the last 7 days, ignoring voided and refunded orders.

WITH sales_7d AS (
  SELECT li ->> 'sku' AS sku, SUM((li ->> 'quantity')::int) AS units
  FROM orders o
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(o.order_data -> 'line_items', '[]'::jsonb)) li
  WHERE o.created_at >= now() - interval '7 days'
    AND o.payment_status NOT IN ('voided', 'refunded')
  GROUP BY 1
),
moves AS (
  SELECT l.product_id,
         count(*) AS updates,
         (array_agg(l.previous_quantity ORDER BY l.created_at, l.id))[1]           AS qty_before,
         (array_agg(l.current_quantity ORDER BY l.created_at DESC, l.id DESC))[1]  AS qty_after
  FROM inventory_logs l
  WHERE l.created_at >= now() - interval '24 hours'
    AND l.source <> 'seed'
  GROUP BY l.product_id
),
r AS (
  SELECT s.id, s.title, s.sku,
         s.inventory_quantity  AS qty,
         s.effective_threshold AS threshold,
         s.inventory_status    AS status,
         COALESCE(sa.units, 0) AS sold_7d,
         CASE WHEN COALESCE(sa.units, 0) > 0
              THEN round(GREATEST(s.inventory_quantity, 0) / (sa.units / 7.0), 1) END AS days_of_cover,
         m.updates, m.qty_before, m.qty_after
  FROM product_stock_status s
  LEFT JOIN sales_7d sa ON sa.sku = s.sku
  LEFT JOIN moves m     ON m.product_id = s.id
)
SELECT json_build_object(
  'period_start', now() - interval '24 hours',
  'period_end',   now(),
  'totals', json_build_object(
      'products',      count(*),
      'in_stock',      count(*) FILTER (WHERE status = 'in_stock'),
      'low_stock',     count(*) FILTER (WHERE status = 'low_stock'),
      'out_of_stock',  count(*) FILTER (WHERE status = 'out_of_stock'),
      'units_on_hand', COALESCE(sum(GREATEST(qty, 0)), 0),
      'changed_24h',   count(*) FILTER (WHERE updates IS NOT NULL)),
  'out_of_stock', COALESCE(json_agg(json_build_object('title', title, 'sku', sku, 'qty', qty, 'sold_7d', sold_7d)
                                    ORDER BY title) FILTER (WHERE status = 'out_of_stock'), '[]'),
  'low_stock',    COALESCE(json_agg(json_build_object('title', title, 'sku', sku, 'qty', qty, 'threshold', threshold,
                                                      'sold_7d', sold_7d, 'days_of_cover', days_of_cover)
                                    ORDER BY qty::numeric / NULLIF(threshold, 0), title) FILTER (WHERE status = 'low_stock'), '[]'),
  'watch',        COALESCE(json_agg(json_build_object('title', title, 'sku', sku, 'qty', qty, 'sold_7d', sold_7d,
                                                      'days_of_cover', days_of_cover)
                                    ORDER BY days_of_cover) FILTER (WHERE status = 'in_stock' AND days_of_cover < 14), '[]'),
  'changes',      COALESCE(json_agg(json_build_object('title', title, 'sku', sku, 'qty_before', qty_before,
                                                      'qty_after', qty_after, 'updates', updates, 'status', status)
                                    ORDER BY title) FILTER (WHERE updates IS NOT NULL), '[]')
) AS report
FROM r;
