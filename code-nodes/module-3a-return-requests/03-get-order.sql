-- Module 3a · Return requests
-- n8n node: "Get order" (Postgres, Execute Query, Query Parameters)
-- Params, in order: order_number, customer_email, sku
-- Returns ZERO rows when the order does not exist OR belongs to another email (the workflow gives both the
-- same "not found" answer). Otherwise ONE row: the order's payment and fulfilment status, its date, the
-- returned line (null when the SKU is not in the order) and the return settings.
-- Only the first name leaves the database: no address, phone or full name.
-- The orders table is the project's stand-in for Shopify (APP_MODE=mock).
SELECT o.id                                        AS order_row_id,
       c.id                                        AS customer_row_id,
       split_part(trim(c.name), ' ', 1)            AS customer_first_name,
       lower(c.email)                              AS customer_email,
       o.order_number,
       o.payment_status,
       o.fulfillment_status,
       o.created_at                                AS order_created_at,
       o.currency,
       li.line,
       p.id                                        AS product_row_id,
       (SELECT (value #>> '{}')::int FROM settings WHERE key = 'return_window_days') AS return_window_days,
       (SELECT value FROM settings WHERE key = 'returns')                            AS returns_settings
FROM orders o
JOIN customers c ON c.id = o.customer_id
LEFT JOIN LATERAL (
  SELECT jsonb_build_object('product_id', (x ->> 'product_id')::bigint, 'sku', x ->> 'sku', 'title', x ->> 'title',
                            'quantity', (x ->> 'quantity')::int, 'price', (x ->> 'price')::numeric) AS line
  FROM jsonb_array_elements(coalesce(o.order_data -> 'line_items', '[]'::jsonb)) x
  WHERE upper(x ->> 'sku') = upper($3)
  LIMIT 1
) li ON true
LEFT JOIN products p ON p.shopify_product_id = (li.line ->> 'product_id')::bigint
WHERE o.order_number = $1
  AND lower(c.email) = lower($2)
ORDER BY o.created_at DESC
LIMIT 1;
