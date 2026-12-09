-- Module 5 · Product Recommendations
-- n8n node: "Get customer context" (Postgres, Execute Query, credential: Ecommerce DB)
-- Query Parameters: customer_email (from "Validate request" req; '' = guest)
-- (Never write a dollar sign followed by a number in these comments: see 02-save-request.sql.)
-- Settings: On Error = "Continue (using error output)"
-- Returns one row:
--   customer_id         the customer with this email, or empty for a guest / unknown email
--   owned               products this customer already bought: [{ product_id, title, category }]
--                       From their orders, except refunded and voided ones (pending and partially refunded
--                       still count). Line items name products by their Shopify id.
--                       Only these three fields: no address, phone, amounts or dates ever leave this query.
--   owned_categories    the categories of those products (this is all the AI is told about the history)
--   catalog_categories  the categories of active products, sorted (the only categories a request can use)
-- Only the history of THIS email is read: the email comes from the trusted form caller, never from the AI.
WITH me AS (
  SELECT (SELECT id FROM customers WHERE lower(email) = lower(NULLIF($1, '')) ORDER BY id LIMIT 1) AS id
),
owned AS (
  SELECT DISTINCT p.id AS product_id, p.title, p.category
  FROM me
  JOIN orders o ON o.customer_id = me.id AND o.payment_status NOT IN ('refunded', 'voided')
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(o.order_data -> 'line_items', '[]'::jsonb)) li
  JOIN products p ON p.shopify_product_id = (li ->> 'product_id')::bigint
)
SELECT
  me.id AS customer_id,
  COALESCE((SELECT json_agg(json_build_object('product_id', product_id, 'title', title, 'category', category)
                            ORDER BY title) FROM owned), '[]'::json) AS owned,
  COALESCE((SELECT json_agg(DISTINCT category) FROM owned WHERE category IS NOT NULL), '[]'::json) AS owned_categories,
  COALESCE((SELECT json_agg(DISTINCT category) FROM products WHERE status = 'active' AND category IS NOT NULL),
           '[]'::json) AS catalog_categories
FROM me;
