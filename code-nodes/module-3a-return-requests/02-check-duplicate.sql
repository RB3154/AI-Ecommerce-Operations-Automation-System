-- Module 3a · Return requests
-- n8n node: "Check duplicate" (Postgres, Execute Query, Query Parameters)
-- Params, in order: request_reference, customer_email
-- Returns ONE row always: found, same_owner, and the request's statuses (only for the same customer).
-- Why: a resent form must not create a second request. The stored statuses go back only to the customer
-- who sent it, so guessing someone else's reference reveals nothing.
WITH r AS (
  SELECT rr.eligibility_status, rr.approval_status, rr.refund_status,
         lower(c.email) = lower($2) AS same_owner
  FROM return_requests rr
  LEFT JOIN customers c ON c.id = rr.customer_id
  WHERE rr.request_reference = $1
)
SELECT EXISTS (SELECT 1 FROM r)                                   AS found,
       coalesce((SELECT same_owner FROM r), false)                AS same_owner,
       (SELECT eligibility_status FROM r WHERE same_owner)        AS eligibility_status,
       (SELECT approval_status FROM r WHERE same_owner)           AS approval_status,
       (SELECT refund_status FROM r WHERE same_owner)             AS refund_status;
