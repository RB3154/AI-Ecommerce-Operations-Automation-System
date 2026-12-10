-- Module 3a · Return requests
-- n8n node: "Save request" (Postgres, Execute Query, Query Parameters)
-- Params, in order: request_reference, order_row_id, customer_row_id, product_row_id, reason,
--                   requested_resolution, additional_info (empty text = none)
-- Returns ONE row: request_row_id (null unless new) and save_result:
--   new          the request was stored, status pending_verification
--   duplicate    this request_reference was already stored (a resent form)
--   open_return  this product of this order already has an open return (first duplicate-refund guard:
--                the return_requests_active_uq index)
-- ON CONFLICT DO NOTHING covers both unique rules, so two identical requests at the same moment store one row.
WITH ins AS (
  INSERT INTO return_requests (request_reference, order_id, customer_id, product_id, return_reason,
                               requested_resolution, additional_info, is_simulated)
  VALUES ($1, $2, $3, $4, $5, $6, nullif($7, ''), true)
  ON CONFLICT DO NOTHING
  RETURNING id
)
SELECT (SELECT id FROM ins) AS request_row_id,
       CASE WHEN EXISTS (SELECT 1 FROM ins) THEN 'new'
            WHEN EXISTS (SELECT 1 FROM return_requests WHERE request_reference = $1) THEN 'duplicate'
            ELSE 'open_return' END AS save_result;
