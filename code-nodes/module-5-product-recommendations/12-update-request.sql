-- Module 5 · Product Recommendations
-- n8n nodes: "Update request (answered)" and "Update request (no match)" (Postgres, Execute Query,
-- credential: Ecommerce DB). Same query in both.
-- Query Parameters, in this order:
--   request_row_id (from "Save request"), status ('answered' / 'fallback' / 'no_match'),
--   preferences (JSON of "Clean preferences" prefs), candidate ids (JSON array of products.id that passed the
--   rules), recommended ids (JSON array of products.id shown), reply (JSON of the body sent), problems (JSON array)
-- (Never write a dollar sign followed by a number in these comments: see 02-save-request.sql.)
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)".
-- The ending runs on both outputs: the customer gets the reply either way; a failed save is logged as an error
-- (the row stays 'received', so a resend after 5 minutes is processed again).
-- Returns the updated row: request_row_id, status (no row if the id doesn't exist).
UPDATE recommendation_requests
SET status                  = $2,
    preferences             = NULLIF($3, '')::jsonb,
    candidate_product_ids   = ARRAY(SELECT jsonb_array_elements_text(COALESCE(NULLIF($4, '')::jsonb, '[]'::jsonb))::bigint),
    recommended_product_ids = ARRAY(SELECT jsonb_array_elements_text(COALESCE(NULLIF($5, '')::jsonb, '[]'::jsonb))::bigint),
    reply                   = NULLIF($6, '')::jsonb,
    problems                = COALESCE(NULLIF($7, '')::jsonb, '[]'::jsonb)
WHERE id = $1::text::bigint
RETURNING id AS request_row_id, status;
