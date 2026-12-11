-- SUB · Error Handler → "Release stuck tickets" (Postgres, Execute Query; runs every 20 minutes)
-- No query parameters.
--
-- Backstop for hard crashes (n8n itself died, so no error workflow ran): any Shopify ticket (source 'shopify') still
-- processing 20 minutes after its last delivery is released (processing -> failed), so the Guard lets
-- Shopify's next retry through. No run in this project takes anywhere near 20 minutes.
-- Returns one row: how many were released and their event types (no customer data).
WITH released AS (
  UPDATE processed_events
     SET status = 'failed',
         error_message = 'released by sweep: stuck in processing over 20 minutes'
   WHERE source = 'shopify'           -- only Shopify tickets (other senders may use this table later)
     AND status = 'processing'
     AND last_received_at < now() - interval '20 minutes'
  RETURNING event_type
)
SELECT count(*)::int AS released,
       COALESCE(jsonb_agg(DISTINCT event_type ORDER BY event_type), '[]'::jsonb) AS event_types
FROM released;
