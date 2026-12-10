-- Module 3a · Return requests
-- n8n node: "Save verdict" (Postgres, Execute Query, Query Parameters)
-- Params, in order: request_row_id, category (empty = none), eligibility_status, eligibility_notes,
--                   refund_amount (empty = none), token_hash (empty = no link), expires_at (empty when no link)
-- Returns ONE row (request_row_id, eligibility_status, approval_status), or NO row if the request was no longer
-- pending_verification (it is never reopened).
-- With a token_hash the request waits for a person (approval_status pending) and its one-time link is stored
-- in the same statement, so there is never a pending request without a link.
WITH upd AS (
  UPDATE return_requests
  SET reason_category    = nullif($2, ''),
      eligibility_status = $3,
      eligibility_notes  = $4,
      refund_amount      = nullif($5::text, '')::numeric,
      approval_status    = CASE WHEN $6 <> '' THEN 'pending' ELSE 'not_requested' END
  WHERE id = $1
    AND eligibility_status = 'pending_verification'
  RETURNING id, eligibility_status, approval_status
), link AS (
  INSERT INTO refund_decision_links (return_request_id, token_hash, expires_at)
  SELECT id, $6, nullif($7, '')::timestamptz FROM upd WHERE $6 <> ''
  RETURNING id
)
SELECT upd.id AS request_row_id, upd.eligibility_status, upd.approval_status FROM upd;
