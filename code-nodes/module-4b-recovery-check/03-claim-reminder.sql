-- Module 4b · Recovery check
-- n8n node: "Claim reminder" (Postgres, Execute Query, Query Parameters, runs once per due cart)
-- Params, in order: cart_row_id, attempt_number
-- Claims this reminder BEFORE anything is written or sent, by inserting its abandoned_cart_messages row
-- (status sending). UNIQUE (cart_id, attempt_number) makes the claim work only once: if another run already
-- took it, or it was tried before (sent OR failed), nothing is inserted and claimed is false, so the
-- workflow skips this cart. A reminder is never sent twice.
-- Returns ONE row: claimed, message_row_id (null when not claimed), plus the cart fields the email needs
-- (same as "Find due carts"), so the next nodes never have to look back across the AI step.
WITH ins AS (
  INSERT INTO abandoned_cart_messages (cart_id, attempt_number, status)
  VALUES ($1::bigint, $2::smallint, 'sending')
  ON CONFLICT (cart_id, attempt_number) DO NOTHING
  RETURNING id
)
SELECT EXISTS (SELECT 1 FROM ins) AS claimed,
       (SELECT id FROM ins) AS message_row_id,
       c.id AS cart_row_id,
       c.checkout_id,
       $2::int AS attempt_number,
       lower(coalesce(nullif(c.checkout_data ->> 'email', ''), cu.email)) AS email,
       nullif(c.checkout_data ->> 'first_name', '') AS first_name,
       c.cart_items AS line_items,
       c.cart_value,
       c.currency,
       c.recovery_url,
       ( SELECT split_part(m.body, E'\n\n', 1)
         FROM abandoned_cart_messages m
         WHERE m.cart_id = c.id AND m.attempt_number = 1 AND m.status = 'sent' ) AS previous_opening,
       c.is_simulated
FROM abandoned_carts c
LEFT JOIN customers cu ON cu.id = c.customer_id
WHERE c.id = $1::bigint;
