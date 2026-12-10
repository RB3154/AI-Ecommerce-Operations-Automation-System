-- Module 3b · Refund decision
-- n8n node: "Find link" (Postgres, Execute Query, Query Parameters, Always Output Data on)
-- Params, in order: token_hash
-- Returns ONE row only when the link is unused, not expired, and its request is still waiting (approval_status
-- pending); otherwise NO row (the page then says "This link is no longer valid." and shows nothing else).
-- The row is what the confirm page shows: first name only, no email, address or phone. It includes the customer's
-- own words (return_reason, additional_info), so the approver never decides on the AI's label alone.
-- Reading the page changes nothing; the link is used up only when the decision is confirmed (Record decision).
SELECT rr.id                                   AS request_row_id,
       rr.request_reference,
       split_part(trim(c.name), ' ', 1)        AS customer_first_name,
       o.order_number,
       p.title                                 AS product_title,
       li.quantity,
       rr.return_reason,
       rr.additional_info,
       rr.reason_category                      AS category,
       rr.requested_resolution,
       rr.eligibility_status,
       rr.eligibility_notes,
       rr.refund_amount,
       o.currency,
       (SELECT value ->> 'decision_base_url' FROM settings WHERE key = 'returns') AS decision_base_url
FROM refund_decision_links l
JOIN return_requests rr ON rr.id = l.return_request_id
JOIN orders o           ON o.id = rr.order_id
JOIN products p         ON p.id = rr.product_id
LEFT JOIN customers c   ON c.id = rr.customer_id
LEFT JOIN LATERAL (
  SELECT (x ->> 'quantity')::int AS quantity
  FROM jsonb_array_elements(coalesce(o.order_data -> 'line_items', '[]'::jsonb)) x
  WHERE (x ->> 'product_id')::bigint = p.shopify_product_id
  LIMIT 1
) li ON true
WHERE l.token_hash = $1
  AND l.used_at IS NULL
  AND l.expires_at > now()
  AND rr.approval_status = 'pending';
