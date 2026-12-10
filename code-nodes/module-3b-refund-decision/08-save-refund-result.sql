-- Module 3b · Refund decision
-- n8n node: "Save refund result" (Postgres, Execute Query, Query Parameters)
-- Params, in order: request_row_id, refund_reference (empty when it failed), refund_status (simulated or failed)
-- Returns the row READ BACK (request_row_id, refund_status, refund_reference, order_payment_status), or NO row
-- when the request was not in processing (nothing is changed then).
-- For a simulated refund the order's payment_status follows the money: refunded when this order's refunds
-- add up to its total, otherwise partially_refunded, so the business reports see the money going out.
-- The sum counts the other refunded requests of the order plus this one (a statement sees the table as it
-- was before its own changes).
WITH upd AS (
  UPDATE return_requests
  SET refund_status    = $3,
      refund_reference = nullif($2, ''),
      is_simulated     = CASE WHEN $3 = 'simulated' THEN true ELSE is_simulated END
  WHERE id = $1
    AND refund_status = 'processing'
  RETURNING id, order_id, refund_status, refund_reference, refund_amount
), ord AS (
  UPDATE orders o
  SET payment_status = CASE
        WHEN coalesce((SELECT sum(r.refund_amount) FROM return_requests r
                       WHERE r.order_id = o.id AND r.id <> upd.id AND r.refund_status IN ('simulated', 'refunded')), 0)
             + coalesce(upd.refund_amount, 0) >= o.total_amount
        THEN 'refunded' ELSE 'partially_refunded' END
  FROM upd
  WHERE o.id = upd.order_id
    AND $3 = 'simulated'
  RETURNING o.payment_status
)
SELECT upd.id AS request_row_id,
       upd.refund_status,
       upd.refund_reference,
       coalesce((SELECT payment_status FROM ord), (SELECT payment_status FROM orders WHERE id = upd.order_id)) AS order_payment_status
FROM upd;
