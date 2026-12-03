-- Module 7 · Business Report, Stage 1
-- n8n node: "Get business metrics" (Postgres node, Operation: Execute Query, credential: Ecommerce DB)
-- Query Parameters (Options > Query Parameters), from "Set report period", in this order:
--   period_start, period_end, prev_start, prev_end
-- (Never write a dollar sign followed by a number in these comments: n8n fills in parameters everywhere,
--  comments included.)
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)"
--
-- EVERY number in the business report comes from this one query (the AI only gets to write words).
-- Windows are half-open: created_at >= start AND created_at < end.
-- Returns ONE row with ONE column, "metrics" (JSON):
--   current / previous   the same metrics for this period and the one before it:
--     orders             all orders created in the window
--     cancelled          voided or refunded orders
--     completed          fulfilled and not cancelled
--     pending            not fulfilled and not cancelled
--     sales              sum of order totals, cancelled orders excluded
--     aov                average order value = sales / (orders - cancelled), null when there are none
--     returns            return requests created in the window
--     refund_amount      refunds marked refunded or simulated, by when the return was last updated
--     carts              abandoned checkouts created in the window; carts_recoverable = pending or contacted
--     support            support conversations created in the window; escalated = handed to a person
--   inventory            products out of stock / low on stock right now (product_stock_status, same rule as 6b)
--   data_quality         incomplete records in the current window: orders with no customer,
--                        refunded returns with no refund amount
--   store, owner_email   who the email is from and who it goes to (settings table)

WITH w(name, lo, hi) AS (
  VALUES ('current',  $1::timestamptz, $2::timestamptz),
         ('previous', $3::timestamptz, $4::timestamptz)
),
per_window AS (
  SELECT w.name,
         json_build_object(
           'orders',            o.orders,
           'completed',         o.completed,
           'pending',           o.pending,
           'cancelled',         o.cancelled,
           'sales',             round(o.sales, 2),
           'aov',               CASE WHEN o.orders - o.cancelled > 0
                                     THEN round(o.sales / (o.orders - o.cancelled), 2) END,
           'returns',           rr.returns,
           'refund_amount',     round(rf.refund_amount, 2),
           'carts',             ac.carts,
           'carts_recoverable', ac.recoverable,
           'support',           sc.support,
           'escalated',         sc.escalated
         ) AS m,
         o.without_customer,
         rf.without_amount
  FROM w
  CROSS JOIN LATERAL (
    SELECT count(*)                                                                     AS orders,
           count(*) FILTER (WHERE payment_status IN ('voided', 'refunded'))             AS cancelled,
           count(*) FILTER (WHERE payment_status NOT IN ('voided', 'refunded')
                              AND fulfillment_status = 'fulfilled')                      AS completed,
           count(*) FILTER (WHERE payment_status NOT IN ('voided', 'refunded')
                              AND fulfillment_status <> 'fulfilled')                     AS pending,
           COALESCE(sum(total_amount) FILTER (WHERE payment_status NOT IN ('voided', 'refunded')), 0) AS sales,
           count(*) FILTER (WHERE customer_id IS NULL)                                  AS without_customer
    FROM orders
    WHERE created_at >= w.lo AND created_at < w.hi
  ) o
  CROSS JOIN LATERAL (
    SELECT count(*) AS returns
    FROM return_requests
    WHERE created_at >= w.lo AND created_at < w.hi
  ) rr
  CROSS JOIN LATERAL (
    SELECT COALESCE(sum(refund_amount), 0)          AS refund_amount,
           count(*) FILTER (WHERE refund_amount IS NULL) AS without_amount
    FROM return_requests
    WHERE refund_status IN ('refunded', 'simulated')
      AND updated_at >= w.lo AND updated_at < w.hi
  ) rf
  CROSS JOIN LATERAL (
    SELECT count(*)                                                          AS carts,
           count(*) FILTER (WHERE recovery_status IN ('pending', 'contacted')) AS recoverable
    FROM abandoned_carts
    WHERE created_at >= w.lo AND created_at < w.hi
  ) ac
  CROSS JOIN LATERAL (
    SELECT count(*)                                                    AS support,
           count(*) FILTER (WHERE conversation_status = 'escalated')  AS escalated
    FROM support_conversations
    WHERE created_at >= w.lo AND created_at < w.hi
  ) sc
),
stock AS (
  SELECT
    COALESCE(json_agg(json_build_object('title', title, 'sku', sku) ORDER BY title)
             FILTER (WHERE inventory_status = 'out_of_stock'), '[]') AS out_of_stock,
    COALESCE(json_agg(json_build_object('title', title, 'sku', sku, 'qty', inventory_quantity,
                                        'threshold', effective_threshold)
                      ORDER BY inventory_quantity::numeric / NULLIF(effective_threshold, 0), title)
             FILTER (WHERE inventory_status = 'low_stock'), '[]') AS low_stock
  FROM product_stock_status
)
SELECT json_build_object(
  'current',  cur.m,
  'previous', prev.m,
  'inventory', json_build_object('out_of_stock', stock.out_of_stock, 'low_stock', stock.low_stock),
  'data_quality', json_build_object('orders_without_customer', cur.without_customer,
                                    'refunds_without_amount',  cur.without_amount),
  'store', json_build_object('name',          (SELECT value ->> 'name' FROM settings WHERE key = 'store'),
                             'support_email', (SELECT value ->> 'support_email' FROM settings WHERE key = 'store')),
  'owner_email', (SELECT value ->> 'owner_email' FROM settings WHERE key = 'reporting')
) AS metrics
FROM per_window cur
JOIN per_window prev ON prev.name = 'previous'
CROSS JOIN stock
WHERE cur.name = 'current';
