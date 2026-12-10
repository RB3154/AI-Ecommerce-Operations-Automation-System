-- Module 4b · Recovery check
-- n8n node: "Close finished carts" (Postgres, Execute Query, no parameters)
-- Runs FIRST in every check, before any email, so a cart that is finished is never reminded.
-- Only carts still open (pending or contacted) change, each at most once, first rule that matches wins:
--   1. recovered  the shopper bought: an order with this checkout_id (real Shopify), or an order by the same
--                 customer (customer id, or the same email for guests) placed after the cart, not voided.
--                 recovered_order_id points at the first such order.
--   2. exhausted  the cart is older than expire_after_days (3): we give up.
--   3. cancelled  no marketing consent (note no_marketing_consent) or no email (note no_email): never emailed.
-- All of them get next_follow_up_at = NULL. Returns ONE row with the four counts (for the run log).
WITH cfg AS (
  SELECT (value ->> 'expire_after_days')::int AS expire_days FROM settings WHERE key = 'abandoned_cart'
), open_carts AS (
  SELECT c.id, c.checkout_id, c.customer_id, c.created_at, c.accepts_marketing,
         lower(coalesce(nullif(c.checkout_data ->> 'email', ''), cu.email)) AS email
  FROM abandoned_carts c
  LEFT JOIN customers cu ON cu.id = c.customer_id
  WHERE c.recovery_status IN ('pending', 'contacted')
  FOR UPDATE OF c
), decided AS (
  SELECT oc.id, bought.order_id,
         CASE WHEN bought.order_id IS NOT NULL THEN 'recovered'
              WHEN oc.created_at < now() - make_interval(days => cfg.expire_days) THEN 'exhausted'
              WHEN NOT oc.accepts_marketing THEN 'cancelled'
              WHEN oc.email IS NULL THEN 'cancelled'
         END AS new_status,
         CASE WHEN bought.order_id IS NOT NULL
                OR oc.created_at < now() - make_interval(days => cfg.expire_days) THEN NULL
              WHEN NOT oc.accepts_marketing THEN 'no_marketing_consent'
              WHEN oc.email IS NULL THEN 'no_email'
         END AS note
  FROM open_carts oc
  CROSS JOIN cfg
  LEFT JOIN LATERAL (
    SELECT o.id AS order_id
    FROM orders o
    LEFT JOIN customers ocu ON ocu.id = o.customer_id
    WHERE o.payment_status <> 'voided'
      AND ( o.order_data ->> 'checkout_id' = oc.checkout_id::text
            OR ( o.created_at > oc.created_at
                 AND ( (oc.customer_id IS NOT NULL AND o.customer_id = oc.customer_id)
                       OR (oc.email IS NOT NULL
                           AND oc.email IN (lower(o.order_data ->> 'email'), lower(ocu.email))) ) ) )
    ORDER BY o.created_at
    LIMIT 1
  ) bought ON true
), upd AS (
  UPDATE abandoned_carts c
  SET recovery_status = d.new_status,
      recovered_order_id = d.order_id,
      next_follow_up_at = NULL,
      checkout_data = CASE WHEN d.note IS NULL THEN c.checkout_data
                           ELSE c.checkout_data || jsonb_build_object('recovery_note', d.note) END
  FROM decided d
  WHERE c.id = d.id AND d.new_status IS NOT NULL
  RETURNING d.new_status, d.note
)
SELECT count(*) FILTER (WHERE new_status = 'recovered')::int AS recovered,
       count(*) FILTER (WHERE new_status = 'exhausted')::int AS exhausted,
       count(*) FILTER (WHERE note = 'no_marketing_consent')::int AS cancelled_no_consent,
       count(*) FILTER (WHERE note = 'no_email')::int AS cancelled_no_email
FROM upd;
