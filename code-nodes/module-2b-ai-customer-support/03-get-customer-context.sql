-- Module 2b · AI Customer Support
-- n8n node: "Get customer context" (Postgres, Execute Query, credential: Ecommerce DB)
-- Query Parameters, in this order:
--   customer_email and session_id (from "Validate message"), conversation_id (from "Save message")
-- (Never write a dollar sign followed by a number in these comments: see 02-save-message.sql.)
-- Returns one row: customer_id, customer_name (both empty for a guest), history
-- history = the last 5 earlier turns of THIS session, oldest first, without the message being answered now.
-- Each turn: customer_message, ai_response, created_at. The AI reads it as conversation memory (data, not rules).
-- Only turns from the SAME customer count (guests: only guest turns). Session ids come from the client, so
-- without this someone could reuse another person's session id and get their chat into the AI's memory.
WITH me AS (
  SELECT (SELECT id FROM customers WHERE lower(email) = lower($1) ORDER BY id LIMIT 1) AS id
)
SELECT
  me.id AS customer_id,
  (SELECT name FROM customers WHERE id = me.id) AS customer_name,
  COALESCE((
    SELECT json_agg(json_build_object('customer_message', t.customer_message,
                                      'ai_response', t.ai_response,
                                      'created_at', t.created_at) ORDER BY t.created_at, t.id)
    FROM (
      SELECT id, customer_message, ai_response, created_at
      FROM support_conversations
      WHERE session_id = $2 AND id <> $3 AND customer_id IS NOT DISTINCT FROM me.id
      ORDER BY created_at DESC, id DESC
      LIMIT 5
    ) t
  ), '[]'::json) AS history
FROM me;
