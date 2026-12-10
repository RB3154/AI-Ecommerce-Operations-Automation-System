-- Module 4b · Recovery check
-- n8n node: "Find due carts" (Postgres, Execute Query, no parameters, Always Output Data on)
-- Runs right after "Close finished carts", so every cart left open may really be reminded.
-- Due = still open (pending or contacted), consent given, an email known, its reminder time has come,
-- and fewer than max_attempts (2) reminders used. Oldest due first, at most max_carts_per_run (50) per run;
-- the rest simply wait for the next run.
-- previous_opening = the first paragraph of reminder 1, only if reminder 1 was really SENT (a failed one was
-- never seen by the shopper, so reminder 2 must not refer to it).
-- Returns one row per due cart (no rows = nothing due).
WITH cfg AS (
  SELECT (value ->> 'max_attempts')::int AS max_attempts,
         (value ->> 'max_carts_per_run')::int AS max_carts
  FROM settings WHERE key = 'abandoned_cart'
)
SELECT c.id AS cart_row_id,
       c.checkout_id,
       c.recovery_attempts + 1 AS attempt_number,
       lower(coalesce(nullif(c.checkout_data ->> 'email', ''), cu.email)) AS email,
       nullif(c.checkout_data ->> 'first_name', '') AS first_name,
       c.cart_items AS line_items,
       c.cart_value,
       c.currency,
       c.recovery_url,
       ( SELECT split_part(m.body, E'\n\n', 1)
         FROM abandoned_cart_messages m
         WHERE m.cart_id = c.id AND m.attempt_number = 1 AND m.status = 'sent' ) AS previous_opening
FROM abandoned_carts c
LEFT JOIN customers cu ON cu.id = c.customer_id
CROSS JOIN cfg
WHERE c.recovery_status IN ('pending', 'contacted')
  AND c.accepts_marketing
  AND coalesce(nullif(c.checkout_data ->> 'email', ''), cu.email) IS NOT NULL
  AND c.next_follow_up_at <= now()
  AND c.recovery_attempts < cfg.max_attempts
ORDER BY c.next_follow_up_at, c.id
LIMIT (SELECT max_carts FROM cfg);
