-- Module 5 · Product Recommendations
-- n8n node: "Save request" (Postgres, Execute Query, credential: Ecommerce DB)
-- Query Parameters, in this order (all from "Validate request" req):
--   request_id, session_id, customer_email ('' = guest), message, form_fields (JSON text of req.form)
-- (Never write a dollar sign followed by a number in these comments: n8n fills in parameters everywhere,
--  comments included, and a message with a line break would end the comment and become SQL.)
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)"
-- Saves the request (status received) and ALWAYS returns exactly one row:
--   request_row_id, is_new, previous_reply (the stored reply JSON, or empty), previous_status
-- Duplicate guard: external_request_id is UNIQUE. A resent request (double click, retry) hits the conflict,
-- changes nothing, and comes back with is_new = false and the reply already stored for it.
-- Why DO UPDATE and not DO NOTHING: with DO NOTHING a second request racing the first would get NO row back.
-- xmax = 0 is true only for a freshly inserted row.
-- Stuck request: if a run broke after this save, the row stays 'received' and was never answered. A resend is
-- processed again (is_new = true) once the last attempt is over 5 minutes old: the update stamps
-- context.reprocessed_at = now(), and is_new checks for that stamp. Younger rows stay duplicates, so a double
-- click while the first run is still working is never answered twice.
-- Same owner only (the 2b rule): request ids come from the sender, so a row is only "theirs" when the stored
-- session AND customer match this request. Someone else's id is still a duplicate (never saved twice), but
-- they get none of the earlier reply or status and cannot restart the stuck row. Two guests count as the same
-- customer, so for guests the session decides. An email not found in customers is a guest.
WITH me AS (
  SELECT (SELECT id FROM customers WHERE lower(email) = lower(NULLIF($3, '')) ORDER BY id LIMIT 1) AS id
)
INSERT INTO recommendation_requests (external_request_id, session_id, customer_id, customer_message, form_fields, status)
SELECT $1, $2, me.id, $4, COALESCE(NULLIF($5, '')::jsonb, '{}'::jsonb), 'received' FROM me
ON CONFLICT (external_request_id) DO UPDATE SET context = CASE
    WHEN recommendation_requests.status = 'received'
     AND COALESCE((recommendation_requests.context ->> 'reprocessed_at')::timestamptz, recommendation_requests.created_at)
         < now() - interval '5 minutes'
     AND recommendation_requests.session_id = $2
     AND recommendation_requests.customer_id IS NOT DISTINCT FROM
         (SELECT id FROM customers WHERE lower(email) = lower(NULLIF($3, '')) ORDER BY id LIMIT 1)
    THEN recommendation_requests.context || jsonb_build_object('reprocessed_at', now())
    ELSE recommendation_requests.context
  END
RETURNING id AS request_row_id,
          (xmax = 0 OR (context ->> 'reprocessed_at')::timestamptz IS NOT DISTINCT FROM now()) AS is_new,
          CASE WHEN xmax = 0 OR (context ->> 'reprocessed_at')::timestamptz IS NOT DISTINCT FROM now()
                 OR NOT (session_id = $2 AND customer_id IS NOT DISTINCT FROM
                         (SELECT id FROM customers WHERE lower(email) = lower(NULLIF($3, '')) ORDER BY id LIMIT 1))
               THEN NULL ELSE reply END AS previous_reply,
          CASE WHEN xmax = 0 OR (context ->> 'reprocessed_at')::timestamptz IS NOT DISTINCT FROM now()
                 OR NOT (session_id = $2 AND customer_id IS NOT DISTINCT FROM
                         (SELECT id FROM customers WHERE lower(email) = lower(NULLIF($3, '')) ORDER BY id LIMIT 1))
               THEN NULL ELSE status END AS previous_status;
