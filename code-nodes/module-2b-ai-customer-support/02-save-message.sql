-- Module 2b · AI Customer Support
-- n8n node: "Save message" (Postgres, Execute Query, credential: Ecommerce DB)
-- Query Parameters, in this order (all from "Validate message" msg):
--   message_id, session_id, customer_email, channel, message
-- (Never write a dollar sign followed by a number in these comments: n8n fills in parameters everywhere,
--  comments included, and a message with a line break would end the comment and become SQL.)
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)"
-- Saves the customer's message (status received) and ALWAYS returns exactly one row:
--   conversation_id, is_new, previous_reply, previous_status
-- Duplicate guard: external_message_id is UNIQUE. A re-sent message (double click, retry) hits the conflict,
-- changes nothing, and comes back with is_new = false and the reply already stored for it.
-- Why DO UPDATE and not DO NOTHING: with DO NOTHING a second request racing the first would get NO row back.
-- xmax = 0 is true only for a freshly inserted row.
-- Stuck message: if a run broke after this save (database failure later on), the row stays 'received' and
-- was never answered. A resend is then processed again (is_new = true) once the last attempt is over
-- 5 minutes old: the update stamps context.reprocessed_at = now(), and is_new checks for that stamp.
-- Younger rows stay duplicates, so a double click while the first run is still working is never answered
-- twice; a second resend right after a reprocess sees the fresh stamp and is a duplicate too.
-- Otherwise the update writes the same context back, so nothing changes.
-- Same owner only: message ids come from the sender, so a row is only "theirs" when the stored session AND
-- customer match this request. Someone else's id is still a duplicate (never saved twice), but they get
-- none of the earlier reply or status and cannot restart the stuck row. ("Same owner" below = stored
-- session_id equals this session, and stored customer_id IS NOT DISTINCT FROM this email's customer.)
-- customer_id: the customer with this email, or empty for a guest.
INSERT INTO support_conversations (session_id, external_message_id, customer_id, channel, customer_message,
                                   conversation_status)
VALUES ($2, $1,
        (SELECT id FROM customers WHERE lower(email) = lower($3) ORDER BY id LIMIT 1),
        $4, $5, 'received')
ON CONFLICT (external_message_id) DO UPDATE SET context = CASE
    WHEN support_conversations.conversation_status = 'received'
     AND COALESCE((support_conversations.context ->> 'reprocessed_at')::timestamptz, support_conversations.created_at)
         < now() - interval '5 minutes'
     AND support_conversations.session_id = $2 AND support_conversations.customer_id IS NOT DISTINCT FROM (SELECT id FROM customers WHERE lower(email) = lower($3) ORDER BY id LIMIT 1)
    THEN COALESCE(support_conversations.context, '{}'::jsonb) || jsonb_build_object('reprocessed_at', now())
    ELSE support_conversations.context
  END
RETURNING id AS conversation_id,
          (xmax = 0 OR (context ->> 'reprocessed_at')::timestamptz IS NOT DISTINCT FROM now()) AS is_new,
          CASE WHEN xmax = 0 OR (context ->> 'reprocessed_at')::timestamptz IS NOT DISTINCT FROM now() OR NOT (session_id = $2 AND customer_id IS NOT DISTINCT FROM (SELECT id FROM customers WHERE lower(email) = lower($3) ORDER BY id LIMIT 1)) THEN NULL ELSE ai_response END
            AS previous_reply,
          CASE WHEN xmax = 0 OR (context ->> 'reprocessed_at')::timestamptz IS NOT DISTINCT FROM now() OR NOT (session_id = $2 AND customer_id IS NOT DISTINCT FROM (SELECT id FROM customers WHERE lower(email) = lower($3) ORDER BY id LIMIT 1)) THEN NULL ELSE conversation_status END
            AS previous_status;
