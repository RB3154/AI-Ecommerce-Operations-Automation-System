-- Module 3b · Refund decision
-- n8n node: "Record decision" (Postgres, Execute Query, Query Parameters)
-- Params, in order: token_hash, decision (approved or rejected), decided_by, notes (empty = none)
-- Returns ONE row always: recorded (true only if THIS call made the decision), and the request facts needed
-- for the refund and the messages.
-- Second duplicate-refund guard, all in ONE statement:
--   1. the link is marked used ONLY if it is still unused and not expired (two clicks at once: the second
--      waits for the first, then finds it used and changes nothing);
--   2. the request moves from pending to the decision;
--   3. the approval record is inserted (UNIQUE per request). approved_amount is copied from the stored
--      refund_amount (0 for exchange / store credit), never taken from the form.
WITH link AS (
  UPDATE refund_decision_links
  SET used_at = now()
  WHERE token_hash = $1
    AND used_at IS NULL
    AND expires_at > now()
  RETURNING return_request_id
), req AS (
  UPDATE return_requests rr
  SET approval_status = $2
  FROM link
  WHERE rr.id = link.return_request_id
    AND rr.approval_status = 'pending'
  RETURNING rr.id, rr.request_reference, rr.refund_amount, rr.requested_resolution, rr.order_id, rr.customer_id, rr.product_id
), approval AS (
  INSERT INTO refund_approvals (return_request_id, decision, decided_by, approved_amount, notes)
  SELECT id, $2, $3, CASE WHEN $2 = 'approved' THEN coalesce(refund_amount, 0) END, nullif($4, '')
  FROM req
  RETURNING return_request_id
)
SELECT EXISTS (SELECT 1 FROM approval)          AS recorded,
       req.id                                   AS request_row_id,
       req.request_reference,
       $2::text                                 AS decision,
       req.requested_resolution,
       req.refund_amount,
       lower(c.email)                           AS customer_email,
       split_part(trim(c.name), ' ', 1)         AS customer_first_name,
       o.order_number,
       p.title                                  AS product_title,
       o.currency
FROM (SELECT 1) AS one
LEFT JOIN req          ON true
LEFT JOIN orders o     ON o.id = req.order_id
LEFT JOIN customers c  ON c.id = req.customer_id
LEFT JOIN products p   ON p.id = req.product_id;
