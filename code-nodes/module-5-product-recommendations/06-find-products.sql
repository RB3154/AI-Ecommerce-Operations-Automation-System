-- Module 5 · Product Recommendations
-- n8n node: "Find matching products" (Postgres, Execute Query, credential: Ecommerce DB)
-- Query Parameters, in this order:
--   category ('' = any; from "Clean preferences" prefs), budget_max (empty = no budget; from prefs),
--   customer_id (empty = guest; from "Get customer context")
-- (Never write a dollar sign followed by a number in these comments: see 02-save-request.sql.)
-- Settings: On Error = "Continue (using error output)"
--
-- Guardrail 1, the RULES. The AI only ever sees products that pass here, so it can't break them:
--   active, in the category (if one was asked for), at most budget + the near-miss allowance (if a budget was
--   given), not already owned by this customer (orders except refunded / voided), and in stock.
-- Near-miss rule (settings key "recommendations"): up to over_budget_percent above the budget is allowed and
-- marked over_budget = true; those come after the within-budget ones. over_budget_percent 0 = strict.
-- At most max_candidates products are returned (a large store can't overload the ranking step).
-- Returns ONE row:
--   settings                    { over_budget_percent, max_over_budget_picks, max_candidates } (defaults if missing)
--   budget_limit                budget plus the allowance, or empty when there is no budget
--   candidates                  [{ id, shopify_product_id, title, category, price, currency, stock,
--                                  low_stock_threshold (own or store default), url, specs, tags, over_budget }]
--                               within budget first, then price low to high
--   candidate_count_before_cap  how many passed the rules before the cap
--   out_of_stock_matches        up to 3 titles that pass every rule except stock (for "X is out of stock")
--   cheapest                    { title, price, currency } of the cheapest in-stock, not-owned product in the
--                               category (whole catalogue without a category), ignoring the budget; or empty
-- Prices and stock come from here only: later nodes copy them, the AI never sees them.
WITH cfg AS (
  SELECT COALESCE((s.value ->> 'over_budget_percent')::numeric, 10)  AS pct,
         COALESCE((s.value ->> 'max_over_budget_picks')::int, 1)     AS max_over,
         COALESCE((s.value ->> 'max_candidates')::int, 500)          AS max_candidates
  FROM (SELECT (SELECT value FROM settings WHERE key = 'recommendations') AS value) s
),
args AS (
  SELECT NULLIF($1::text, '')                     AS category,
         NULLIF($2::text, '')::numeric            AS budget,
         NULLIF($3::text, '')::bigint             AS customer_id
),
lim AS (
  SELECT args.*, cfg.*,
         CASE WHEN args.budget IS NULL THEN NULL ELSE round(args.budget * (1 + cfg.pct / 100), 2) END AS budget_limit
  FROM args, cfg
),
owned AS (
  SELECT DISTINCT (li ->> 'product_id')::bigint AS shopify_product_id
  FROM lim
  JOIN orders o ON o.customer_id = lim.customer_id AND o.payment_status NOT IN ('refunded', 'voided')
  CROSS JOIN LATERAL jsonb_array_elements(COALESCE(o.order_data -> 'line_items', '[]'::jsonb)) li
),
eligible AS (            -- every rule except budget and stock
  SELECT p.*,
         COALESCE(p.low_stock_threshold,
                  (SELECT (value #>> '{}')::int FROM settings WHERE key = 'default_low_stock_threshold'), 10) AS threshold
  FROM products p, lim
  WHERE p.status = 'active'
    AND (lim.category IS NULL OR p.category = lim.category)
    AND p.shopify_product_id NOT IN (SELECT shopify_product_id FROM owned)
),
matching AS (            -- plus the budget
  SELECT e.*, (lim.budget IS NOT NULL AND e.price > lim.budget) AS over_budget
  FROM eligible e, lim
  WHERE lim.budget_limit IS NULL OR e.price <= lim.budget_limit
),
ranked AS (
  SELECT m.*, row_number() OVER (ORDER BY m.over_budget, m.price, m.id) AS n
  FROM matching m
  WHERE m.inventory_quantity > 0
)
SELECT
  json_build_object('over_budget_percent', lim.pct, 'max_over_budget_picks', lim.max_over,
                    'max_candidates', lim.max_candidates) AS settings,
  lim.budget_limit,
  COALESCE((SELECT json_agg(json_build_object(
              'id', r.id, 'shopify_product_id', r.shopify_product_id, 'title', r.title, 'category', r.category,
              'price', r.price, 'currency', r.currency, 'stock', r.inventory_quantity,
              'low_stock_threshold', r.threshold, 'url', r.product_url,
              'specs', COALESCE(r.product_data -> 'specs', '{}'::jsonb),
              'tags', COALESCE(r.product_data -> 'tags', '[]'::jsonb),
              'over_budget', r.over_budget) ORDER BY r.n)
            FROM ranked r WHERE r.n <= lim.max_candidates), '[]'::json) AS candidates,
  (SELECT count(*)::int FROM ranked) AS candidate_count_before_cap,
  COALESCE((SELECT json_agg(t.title ORDER BY t.over_budget, t.price, t.id)
            FROM (SELECT * FROM matching WHERE inventory_quantity <= 0 ORDER BY over_budget, price, id LIMIT 3) t),
           '[]'::json) AS out_of_stock_matches,
  (SELECT json_build_object('title', e.title, 'price', e.price, 'currency', e.currency)
   FROM eligible e WHERE e.inventory_quantity > 0 ORDER BY e.price, e.id LIMIT 1) AS cheapest
FROM lim;
