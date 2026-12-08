-- Module 2b · AI Customer Support
-- n8n nodes: "Update conversation (escalated)" and later "Update conversation (answered)"
--            (Postgres, Execute Query, credential: Ecommerce DB)
-- Query Parameters, in this order:
--   conversation_id, status (answered / escalated), intent, confidence, reply, escalation reason, context (JSON text)
-- An empty value (AI off: no intent or confidence; answered: no reason) is stored as NULL.
-- (Never write a dollar sign followed by a number in these comments: see 02-save-message.sql.)
-- Settings: Retry On Fail = on (2 s).
UPDATE support_conversations
SET conversation_status = $2,
    detected_intent     = NULLIF($3::text, ''),
    intent_confidence   = round(NULLIF($4::text, '')::numeric, 2),
    ai_response         = NULLIF($5::text, ''),
    escalation_reason   = NULLIF($6::text, ''),
    context             = COALESCE(NULLIF($7::text, '')::jsonb, '{}'::jsonb)
WHERE id = $1::bigint
RETURNING id AS conversation_id, conversation_status;
