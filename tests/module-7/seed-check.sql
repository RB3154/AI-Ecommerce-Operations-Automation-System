-- Module 7 · checks that the mock data for the business report is loaded.
-- Run as admin, after a reset:
--   docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d ecommerce -v ON_ERROR_STOP=1 -f -' < tests/module-7/seed-check.sql
-- Raises an exception naming the first check that fails; prints SEED CHECK OK when all pass.
DO $$
DECLARE n bigint; m bigint;
BEGIN
  SELECT count(*) INTO n FROM orders;
  IF n <> 55 THEN RAISE EXCEPTION 'seed: expected 55 orders, found %', n; END IF;

  SELECT count(*) INTO n FROM orders WHERE customer_id IS NULL;
  IF n < 1 THEN RAISE EXCEPTION 'seed: expected at least 1 guest order (no customer)'; END IF;

  SELECT count(*) INTO n FROM orders WHERE created_at >= now() - interval '7 days';
  SELECT count(*) INTO m FROM orders WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days';
  IF n <= m THEN RAISE EXCEPTION 'seed: last 7 days (%) should have more orders than the 7 days before (%)', n, m; END IF;

  SELECT count(DISTINCT payment_status) INTO n FROM orders WHERE payment_status IN ('pending', 'refunded', 'voided');
  IF n <> 3 THEN RAISE EXCEPTION 'seed: expected pending, refunded and voided orders'; END IF;

  SELECT count(*) INTO n FROM return_requests;
  IF n <> 6 THEN RAISE EXCEPTION 'seed: expected 6 return requests, found %', n; END IF;

  SELECT count(*) INTO n FROM return_requests WHERE refund_status IN ('refunded', 'simulated') AND refund_amount IS NULL;
  IF n < 1 THEN RAISE EXCEPTION 'seed: expected a refunded return with no amount (data-quality case)'; END IF;

  SELECT count(*) INTO n FROM support_conversations;
  IF n <> 12 THEN RAISE EXCEPTION 'seed: expected 12 support conversations, found %', n; END IF;

  SELECT count(*) INTO n FROM support_conversations WHERE conversation_status = 'escalated';
  IF n <> 3 THEN RAISE EXCEPTION 'seed: expected 3 escalated support conversations, found %', n; END IF;

  SELECT count(*) INTO n FROM abandoned_carts;
  IF n <> 5 THEN RAISE EXCEPTION 'seed: expected 5 abandoned carts, found %', n; END IF;

  IF (SELECT value ->> 'owner_email' FROM settings WHERE key = 'reporting') IS DISTINCT FROM 'owner@mock-store.local' THEN
    RAISE EXCEPTION 'seed: settings.reporting.owner_email missing';
  END IF;

  SELECT (SELECT count(*) FROM orders WHERE NOT is_simulated)
       + (SELECT count(*) FROM return_requests WHERE NOT is_simulated)
       + (SELECT count(*) FROM abandoned_carts WHERE NOT is_simulated) INTO n;
  IF n <> 0 THEN RAISE EXCEPTION 'seed: % rows are not marked is_simulated', n; END IF;
END $$;
\echo SEED CHECK OK
