-- Module 4b · Recovery check
-- n8n node: "Record result" (Postgres, Execute Query, Query Parameters, runs once per claimed cart)
-- Params, in order: message_row_id, cart_row_id, status (sent or failed), writer (ai or template), subject, body,
--                   error_message (empty = none)
-- One statement, so the message row and the cart can never disagree:
--   message: sending -> sent (with sent_at) or failed (with the error).
--   cart:    sent OR failed, the reminder counts: recovery_attempts = this attempt number, next reminder
--            follow_up_after_hours (24) from now, or none after the last one (max_attempts).
--            Only when sent: status contacted and last_contacted_at = now. A failed email never marks the
--            cart failed; it simply gets its next reminder at the normal time.
-- Only a message still in sending and a cart still open change (a replayed run changes nothing).
-- Returns ONE row (message_status, recovery_status, recovery_attempts, next_follow_up_at), or no row.
WITH cfg AS (
  SELECT (value ->> 'follow_up_after_hours')::int AS follow_hours,
         (value ->> 'max_attempts')::int AS max_attempts
  FROM settings WHERE key = 'abandoned_cart'
), msg AS (
  UPDATE abandoned_cart_messages m
  SET status = $3,
      writer = nullif($4, ''),
      subject = $5,
      body = $6,
      error_message = nullif($7, ''),
      sent_at = CASE WHEN $3 = 'sent' THEN now() END
  WHERE m.id = $1::bigint AND m.cart_id = $2::bigint AND m.status = 'sending'
    AND $3 IN ('sent', 'failed')
    AND EXISTS (SELECT 1 FROM abandoned_carts c WHERE c.id = m.cart_id AND c.recovery_status IN ('pending', 'contacted'))
  RETURNING m.cart_id, m.attempt_number, m.status
), cart AS (
  UPDATE abandoned_carts c
  SET recovery_attempts = greatest(c.recovery_attempts, msg.attempt_number),
      next_follow_up_at = CASE WHEN msg.attempt_number >= cfg.max_attempts THEN NULL
                               ELSE now() + make_interval(hours => cfg.follow_hours) END,
      recovery_status = CASE WHEN msg.status = 'sent' THEN 'contacted' ELSE c.recovery_status END,
      last_contacted_at = CASE WHEN msg.status = 'sent' THEN now() ELSE c.last_contacted_at END
  FROM msg, cfg
  WHERE c.id = msg.cart_id
  RETURNING c.recovery_status, c.recovery_attempts, c.next_follow_up_at
)
SELECT msg.status AS message_status, cart.recovery_status, cart.recovery_attempts, cart.next_follow_up_at
FROM msg, cart;
