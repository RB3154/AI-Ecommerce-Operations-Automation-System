-- Test for code-nodes/module-7-business-report/06-save-report.sql
--   bash tests/module-7/run-sql-test.sh code-nodes/module-7-business-report/06-save-report.sql tests/module-7/save.test.sql text,timestamptz,timestamptz,text,text
-- The query always returns exactly ONE row: is_new = true with the new id the first time, is_new = false
-- (and no id) when this period was already reported, so the workflow stops before emailing it again.
-- Rolled back afterwards.

EXECUTE q('daily', '2020-01-01 18:30Z', '2020-01-02 18:30Z', '{"current": {"orders": 7}}', E'Test summary.\nSecond line.') \gset first_
EXECUTE q('daily', '2020-01-01 18:30Z', '2020-01-02 18:30Z', '{}', 'Again.') \gset second_
-- the same start date as a WEEKLY report is a different report
EXECUTE q('weekly', '2020-01-01 18:30Z', '2020-01-08 18:30Z', '{}', 'Weekly.') \gset weekly_
SELECT set_config('t.first_new', :'first_is_new', true), set_config('t.first_id', :'first_id', true),
       set_config('t.second_new', :'second_is_new', true), set_config('t.second_id_set', :{?second_id}::text, true),
       set_config('t.weekly_new', :'weekly_is_new', true) \g /dev/null

DO $$
DECLARE r reports%ROWTYPE;
BEGIN
  IF current_setting('t.first_new') <> 't'  THEN RAISE EXCEPTION 'save: first save is_new = %', current_setting('t.first_new'); END IF;
  IF current_setting('t.first_id') = ''     THEN RAISE EXCEPTION 'save: first save returned no id'; END IF;
  IF current_setting('t.second_new') <> 'f' THEN RAISE EXCEPTION 'save: second save is_new = %', current_setting('t.second_new'); END IF;
  IF current_setting('t.second_id_set') <> 'false' THEN RAISE EXCEPTION 'save: second save returned an id'; END IF;
  IF current_setting('t.weekly_new') <> 't' THEN RAISE EXCEPTION 'save: weekly save is_new = %', current_setting('t.weekly_new'); END IF;
  SELECT * INTO r FROM reports WHERE report_type = 'daily' AND period_start = '2020-01-01 18:30Z';
  IF r.ai_summary <> E'Test summary.\nSecond line.' THEN RAISE EXCEPTION 'save: the first report was overwritten (%)', r.ai_summary; END IF;
  IF (r.metrics #>> '{current,orders}')::int <> 7 THEN RAISE EXCEPTION 'save: metrics not stored as JSON'; END IF;
END $$;
\echo SAVE TESTS OK
