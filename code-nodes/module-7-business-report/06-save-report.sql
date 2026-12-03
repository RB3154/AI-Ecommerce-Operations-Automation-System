-- Module 7 · Business Report, Stage 3
-- n8n node: "Save report" (Postgres node, Operation: Execute Query, credential: Ecommerce DB)
-- Query Parameters (Options > Query Parameters), in this order:
--   report type, period start, period end, metrics (JSON text), the checked summary
-- (Never write a dollar sign followed by a number in these comments: n8n fills in parameters everywhere,
--  comments included, and a summary with a line break would end the comment and become SQL.)
-- Settings: Retry On Fail = on (2 s), On Error = "Continue (using error output)"
--
-- Saves the report BEFORE anything is sent. The reports table allows one report per type and start date.
-- Always returns exactly ONE row:
--   is_new = true,  id = the new report   -> "Report is new?" continues to the email
--   is_new = false, id = null             -> this period was already reported: stop, send nothing again

WITH ins AS (
  INSERT INTO reports (report_type, period_start, period_end, metrics, ai_summary)
  VALUES ($1, $2::timestamptz, $3::timestamptz, $4::jsonb, $5)
  ON CONFLICT (report_type, period_start) DO NOTHING
  RETURNING id
)
SELECT (SELECT id FROM ins) AS id,
       EXISTS (SELECT 1 FROM ins) AS is_new;
