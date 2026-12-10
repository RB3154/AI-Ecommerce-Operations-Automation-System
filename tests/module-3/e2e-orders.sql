-- Module 3 end-to-end test orders (Priya Sharma, all marked is_simulated). Run ONCE as db_admin, only after asking:
-- The tests/ folder is not mounted in the Postgres container, so pipe the file in (from the project root):
--   Bash:       docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce < tests/module-3/e2e-orders.sql
--   PowerShell: Get-Content -Raw tests/module-3/e2e-orders.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce
-- Safe to re-run: existing numbers are skipped.
-- Seeded orders are never used by the refund tests, so their payment status stays untouched.
--   #T3001  paid, fulfilled, 12 days ago   Stride Lite Running Shoes x1 (2499)         -> eligible, then approved + simulated refund
--   #T3002  paid, fulfilled, 41 days ago   Stride Lite Running Shoes x1 (2499)         -> ineligible: past the window
--   #T3003  paid, unfulfilled, 2 days ago  Stride Lite Running Shoes x1 (2499)         -> ineligible: not shipped
--   #T3004  paid, fulfilled, 5 days ago    Everyday Sneakers x1 (1999) + Running Socks (3-pack) x2 (449)
--                                          -> needs human review / rejected, and the partial-refund check
INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, payment_status, fulfillment_status,
                    order_data, is_simulated, created_at)
SELECT v.id, v.num, c.id,
       (SELECT sum((li ->> 'quantity')::int * (li ->> 'price')::numeric) FROM jsonb_array_elements(v.lines) li),
       'paid', v.fulfil,
       jsonb_build_object('order_number', v.num, 'line_items', v.lines, 'scenario', 'Module 3 e2e test order'),
       true, now() - make_interval(hours => v.hours)
FROM (VALUES
  (9900003001, '#T3001', 'fulfilled',   288, '[{"product_id": 8000000005, "variant_id": 4400000005, "sku": "FTW-RS-005", "title": "Stride Lite Running Shoes", "quantity": 1, "price": 2499.00}]'::jsonb),
  (9900003002, '#T3002', 'fulfilled',   984, '[{"product_id": 8000000005, "variant_id": 4400000005, "sku": "FTW-RS-005", "title": "Stride Lite Running Shoes", "quantity": 1, "price": 2499.00}]'::jsonb),
  (9900003003, '#T3003', 'unfulfilled',  48, '[{"product_id": 8000000005, "variant_id": 4400000005, "sku": "FTW-RS-005", "title": "Stride Lite Running Shoes", "quantity": 1, "price": 2499.00}]'::jsonb),
  (9900003004, '#T3004', 'fulfilled',   120, '[{"product_id": 8000000008, "variant_id": 4400000008, "sku": "FTW-SN-008", "title": "Everyday Sneakers", "quantity": 1, "price": 1999.00}, {"product_id": 8000000015, "variant_id": 4400000015, "sku": "ACC-SK-015", "title": "Running Socks (3-pack)", "quantity": 2, "price": 449.00}]'::jsonb)
) AS v(id, num, fulfil, hours, lines)
JOIN customers c ON lower(c.email) = 'priya.sharma@example.com'
ON CONFLICT (shopify_order_id) DO NOTHING;
