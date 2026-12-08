-- Module 2b · AI Customer Support
-- n8n node: tool "get_product_availability" (Postgres Tool, Execute Query, credential: Ecommerce DB), used by the AI agent
-- Query Parameters: product name (filled in by the AI).
-- (Never write a dollar sign followed by a number in these comments: see 02-save-message.sql.)
-- Match: every word of 3+ letters in the name must appear in the product title (a final "s" is ignored, so
-- "AuraSound headphones" finds "AuraSound Wireless Headphones"). Active products only, at most 3.
-- Stock comes from the shared product_stock_status view (same rule as Modules 6a/6b). Only the status
-- (in_stock / low_stock / out_of_stock) is returned, never the exact count. Price comes from Postgres, never from the AI.
-- Returns ONE row, column "result" (JSON): found = false, reason  or  found = true, products [title, price, currency, stock_status]
WITH words AS (
  SELECT regexp_replace(w, 's$', '') AS w
  FROM regexp_split_to_table(lower(coalesce($1::text, '')), '[^a-z0-9]+') AS w
  WHERE length(w) >= 3
),
matches AS (
  SELECT s.title, p.price, p.currency, s.inventory_status
  FROM product_stock_status s
  JOIN products p ON p.id = s.id
  WHERE EXISTS (SELECT 1 FROM words)
    AND NOT EXISTS (SELECT 1 FROM words WHERE position(words.w IN lower(s.title)) = 0)
  ORDER BY s.title
  LIMIT 3
)
SELECT CASE WHEN EXISTS (SELECT 1 FROM matches)
            THEN json_build_object('found', true, 'products',
                   (SELECT json_agg(json_build_object('title', title, 'price', to_char(price, 'FM9999999990.00'),
                                                      'currency', currency, 'stock_status', inventory_status)
                                    ORDER BY title) FROM matches))
            ELSE json_build_object('found', false, 'reason', 'No product matches this name')
       END AS result;
