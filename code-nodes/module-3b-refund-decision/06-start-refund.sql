-- Module 3b · Refund decision
-- n8n node: "Start refund" (Postgres, Execute Query, Query Parameters)
-- Params, in order: request_row_id
-- Returns ONE row always: started (true only if THIS call moved the refund from not_started to processing)
-- and the stored refund_amount.
-- Third duplicate-refund guard: only an approved refund request that has not started can start, once.
WITH upd AS (
  UPDATE return_requests
  SET refund_status = 'processing'
  WHERE id = $1
    AND refund_status = 'not_started'
    AND approval_status = 'approved'
    AND requested_resolution = 'refund'
  RETURNING refund_amount
)
SELECT EXISTS (SELECT 1 FROM upd)          AS started,
       (SELECT refund_amount FROM upd)     AS refund_amount;
