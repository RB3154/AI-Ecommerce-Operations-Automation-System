-- SUB · Error Handler → "Record + release" (Postgres, Execute Query; Settings: Always Output Data on,
-- On Error: Continue (using regular output), so the Slack alert still goes out if this fails)
-- Query Parameters (Options → Query Parameters), in Expression mode:
-- [ $json.workflow_name, $json.execution_reference, $json.failed_node, $json.error_message, JSON.stringify({ failed_node: $json.failed_node, n8n_workflow_id: $json.n8n_workflow_id, n8n_workflow_name: $json.n8n_workflow_name, execution_reference: $json.execution_reference, is_trigger_failure: $json.is_trigger_failure, is_simulated: $json.is_simulated }) ]
-- (Shown WITHOUT its double curly braces on purpose: n8n evaluates curly-brace expressions even inside SQL comments.
--  Type the braces around this list in the Query Parameters box.)
--
-- 1. Writes one failed row in automation_logs (event type workflow/crashed).
-- 2. Releases the Shopify ticket that THIS crashed run claimed: processing -> failed, so the Guard lets
--    Shopify's retry through. Only a ticket still processing AND labelled with this run number is touched:
--    another run's ticket, or a finished one, is never changed. No run number (trigger failure) = nothing released.
WITH args AS (
  SELECT $1::text AS workflow_name, $2::text AS exec_ref, $3::text AS node, $4::text AS message, $5::jsonb AS details
),
log AS (
  INSERT INTO automation_logs (workflow_name, execution_reference, event_type, execution_status, error_message, details)
  SELECT workflow_name, exec_ref, 'workflow/crashed', 'failed', message, COALESCE(details, '{}'::jsonb) FROM args
  RETURNING id
),
released AS (
  UPDATE processed_events p
     SET status = 'failed',
         error_message = 'run ' || a.exec_ref || ' crashed at ' || COALESCE(a.node, 'the trigger')
    FROM args a
   WHERE a.exec_ref IS NOT NULL
     AND p.execution_reference = a.exec_ref
     AND p.status = 'processing'
  RETURNING p.id
)
SELECT (SELECT id FROM log) AS log_id, (SELECT count(*) FROM released)::int AS events_released;
