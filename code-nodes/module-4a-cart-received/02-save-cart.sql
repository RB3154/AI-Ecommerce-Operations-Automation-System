-- Module 4a · Cart received
-- n8n node: "Save cart" (Postgres, Execute Query, Query Parameters)
-- Params, in order: checkout_id, email (empty = none), first_name (empty = none), accepts_marketing (true/false),
--                   recovery_url (empty = none), currency, line_items (JSON text), cart_value, abandoned_at (ISO),
--                   is_simulated (true/false)
-- Returns ONE row: cart_row_id (null unless new), save_result (new | duplicate), customer_found.
-- The customer is matched by email (lower-case); a guest keeps customer_id NULL, the email stays in checkout_data.
-- The first reminder is due first_contact_after_hours after the cart was left (from the abandoned_cart setting).
-- ON CONFLICT (checkout_id) DO NOTHING: a checkout already saved is never reset (Shopify may send it again).
WITH cfg AS (
  SELECT (value ->> 'first_contact_after_hours')::int AS first_hours FROM settings WHERE key = 'abandoned_cart'
), cust AS (
  SELECT id FROM customers WHERE lower(email) = lower(nullif($2, ''))
), ins AS (
  INSERT INTO abandoned_carts (checkout_id, customer_id, cart_value, currency, cart_items, recovery_url, recovery_status,
                               recovery_attempts, next_follow_up_at, checkout_data, is_simulated, created_at, updated_at,
                               accepts_marketing)
  SELECT $1::bigint, (SELECT id FROM cust), $8::numeric, $6, $7::jsonb, nullif($5, ''), 'pending', 0,
         $9::timestamptz + make_interval(hours => cfg.first_hours),
         jsonb_build_object('email', nullif($2, ''), 'first_name', nullif($3, ''), 'source', 'checkouts/create'),
         $10::boolean, $9::timestamptz, now(), $4::boolean
  FROM cfg
  ON CONFLICT (checkout_id) DO NOTHING
  RETURNING id
)
SELECT (SELECT id FROM ins) AS cart_row_id,
       CASE WHEN EXISTS (SELECT 1 FROM ins) THEN 'new' ELSE 'duplicate' END AS save_result,
       EXISTS (SELECT 1 FROM cust) AS customer_found;
