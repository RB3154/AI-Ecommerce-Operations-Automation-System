-- SUB · Shopify Webhook Guard → "Claim webhook ID (idempotency)" (Postgres, Execute Query)
-- Query Parameters (Options → Query Parameters), in Expression mode:
-- [ $json.topic, $json.webhook_id, $json.signature_ok, $json.caller_execution_id ]
-- (Shown WITHOUT its double curly braces on purpose: n8n evaluates curly-brace expressions even inside SQL comments.
--  Type the braces around this list in the Query Parameters box.)
--
-- Records the webhook ID in processed_events. If it was already recorded, the event is a duplicate,
-- unless the earlier attempt FAILED, in which case a retry is allowed.
-- Does nothing (returns NULLs) when the signature was not valid.
-- Labels the ticket with the CALLING run's execution id (execution_reference), so SUB · Error Handler can release
-- it if that run crashes. A retry of a failed ticket takes the new run's id; a duplicate keeps the original.
WITH args AS (
  SELECT $1::text AS event_type, $2::text AS event_id, $3::boolean AS signature_ok, $4::text AS exec_ref
),
prior AS (
  SELECT p.status
  FROM processed_events p, args
  WHERE p.source = 'shopify' AND p.event_id = args.event_id
),
claimed AS (
  INSERT INTO processed_events (source, event_type, event_id, execution_reference)
  SELECT 'shopify', event_type, event_id, exec_ref FROM args WHERE signature_ok
  ON CONFLICT (source, event_id) DO UPDATE
    SET received_count   = processed_events.received_count + 1,
        -- A copy of a ticket still 'processing' doesn't move the clock: the 20-minute sweep measures how long
        -- the current attempt has been running, so Shopify's retries can't keep pushing it back.
        last_received_at = CASE WHEN processed_events.status = 'processing' THEN processed_events.last_received_at
                                ELSE now() END,
        status = CASE WHEN processed_events.status = 'failed' THEN 'processing'
                      ELSE processed_events.status END,
        execution_reference = CASE WHEN processed_events.status = 'failed' THEN EXCLUDED.execution_reference
                                   ELSE processed_events.execution_reference END
  RETURNING id, received_count
)
SELECT (SELECT id FROM claimed)             AS event_row_id,
       (SELECT received_count FROM claimed) AS received_count,
       (SELECT status FROM prior)           AS prior_status;
