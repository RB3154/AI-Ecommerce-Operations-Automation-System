-- Module 2b · AI Customer Support
-- n8n node: tool "get_order_status" (Postgres Tool, Execute Query, credential: Ecommerce DB), used by the AI agent
-- Query Parameters, in this order:
--   order number (the ONLY value the AI fills in), customer email (from "Validate message", set by the workflow)
-- The email comes from the webhook, never from the AI, so the AI cannot look up someone else's order:
-- an order that belongs to another email comes back exactly like an order that does not exist.
-- (Never write a dollar sign followed by a number in these comments: see 02-save-message.sql.)
-- Returns ONE row, column "result" (JSON):
--   found = false, reason                     no such order for this customer
--   found = true, order_number, payment_status, fulfillment_status, total, currency, placed_on, items, simulated
-- placed_on = the day the order was PLACED (not shipped): the name says so, because the AI once read "order_date" as a ship date.
-- No address, phone or payment details are returned.
SELECT COALESCE(
  (SELECT json_build_object(
            'found', true,
            'order_number', o.order_number,
            'payment_status', o.payment_status,
            'fulfillment_status', o.fulfillment_status,
            'total', to_char(o.total_amount, 'FM9999999990.00'),
            'currency', o.currency,
            'placed_on', to_char(o.created_at AT TIME ZONE 'Asia/Kolkata', 'FMDD FMMonth YYYY'),
            'items', COALESCE((SELECT json_agg((li ->> 'title') || ' (x' || COALESCE(li ->> 'quantity', '1') || ')')
                               FROM jsonb_array_elements(COALESCE(o.order_data -> 'line_items', '[]'::jsonb)) li), '[]'::json),
            'simulated', o.is_simulated)
   FROM orders o
   JOIN customers c ON c.id = o.customer_id
   WHERE ltrim(o.order_number, '#') = ltrim(btrim($1::text), '#')
     AND btrim($1::text) <> ''
     AND lower(c.email) = lower(btrim($2::text))
   ORDER BY o.created_at DESC
   LIMIT 1),
  json_build_object('found', false, 'reason', 'No order with this number for this customer')
) AS result;
