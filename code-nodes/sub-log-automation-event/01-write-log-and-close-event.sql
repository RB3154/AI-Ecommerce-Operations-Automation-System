-- SUB · Log Automation Event → "Write log + close event" (Postgres, Execute Query)
-- Query Parameters (Options → Query Parameters), in Expression mode:
-- [ $json.workflow_name, $json.execution_reference, $json.event_type, $json.execution_status, $json.error_message || null, $json.details || {}, $json.event_row_id || null, $json.event_status || null ]
-- (Shown WITHOUT its double curly braces on purpose: n8n evaluates curly-brace expressions even inside SQL comments.
--  Type the braces around this list in the Query Parameters box.)
--
-- 1. Writes one row to automation_logs (the run history).
-- 2. If an event_row_id is given (from the webhook guard, Stage 7c), marks that webhook delivery
--    completed or failed in processed_events. Before 7c it is null, so step 2 does nothing.
WITH log AS (
  INSERT INTO automation_logs (workflow_name, execution_reference, event_type, execution_status,
                               error_message, details)
  VALUES ($1, $2, $3, $4, $5, COALESCE($6::jsonb, '{}'::jsonb))
  RETURNING id
),
ev AS (
  UPDATE processed_events
     SET status        = $8::text,
         completed_at  = CASE WHEN $8::text = 'completed' THEN now() END,
         error_message = $5
   WHERE id = $7::bigint AND $8::text IS NOT NULL
  RETURNING id
)
SELECT (SELECT id FROM log) AS log_id, (SELECT count(*) FROM ev)::int AS events_closed;
