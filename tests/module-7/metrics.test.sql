-- Test for code-nodes/module-7-business-report/02-get-business-metrics.sql
--   bash tests/module-7/run-sql-test.sh code-nodes/module-7-business-report/02-get-business-metrics.sql tests/module-7/metrics.test.sql
-- Fixtures are dated January 2020 (India time), far away from the mock data, and rolled back afterwards.
-- Current period = 2 Jan 2020, previous period = 1 Jan 2020.

INSERT INTO orders (shopify_order_id, order_number, total_amount, payment_status, fulfillment_status, created_at) VALUES
  (5599000001, '#T1', 1000.00, 'paid',     'fulfilled',   '2020-01-02 10:00+05:30'),
  (5599000002, '#T2',  500.50, 'paid',     'fulfilled',   '2020-01-02 11:00+05:30'),
  (5599000003, '#T3',  100.00, 'paid',     'fulfilled',   '2020-01-02 00:00:00+05:30'),  -- exactly on the boundary: belongs to 2 Jan
  (5599000004, '#T4',   50.00, 'paid',     'fulfilled',   '2020-01-02 12:00+05:30'),     -- guest (no customer)
  (5599000005, '#T5',  200.00, 'pending',  'unfulfilled', '2020-01-02 13:00+05:30'),
  (5599000006, '#T6',  999.00, 'voided',   'unfulfilled', '2020-01-02 14:00+05:30'),
  (5599000007, '#T7',  300.00, 'refunded', 'unfulfilled', '2020-01-02 15:00+05:30'),
  (5599000008, '#T8',  400.00, 'paid',     'fulfilled',   '2020-01-01 12:00+05:30');     -- previous day

INSERT INTO return_requests (request_reference, order_id, return_reason, refund_status, refund_amount, created_at, updated_at)
SELECT v.ref, o.id, 'test', v.status, v.amount, '2020-01-02 16:00+05:30', '2020-01-02 17:00+05:30'
FROM (VALUES ('T-RR-1', 5599000001, 'simulated', 250.00),
             ('T-RR-2', 5599000002, 'simulated', NULL::numeric)) AS v(ref, oid, status, amount)
JOIN orders o ON o.shopify_order_id = v.oid;

INSERT INTO abandoned_carts (checkout_id, cart_value, recovery_status, created_at) VALUES
  (3399000001, 1200.00, 'pending',   '2020-01-02 09:00+05:30'),
  (3399000002,  800.00, 'recovered', '2020-01-02 09:30+05:30');

INSERT INTO support_conversations (session_id, channel, customer_message, conversation_status, created_at) VALUES
  ('t7-1', 'form', 'test', 'answered',  '2020-01-02 08:00+05:30'),
  ('t7-2', 'form', 'test', 'answered',  '2020-01-02 08:10+05:30'),
  ('t7-3', 'form', 'test', 'escalated', '2020-01-02 08:20+05:30');

-- ecommerce_app may not create temp tables (least privilege), so results go through psql variables
-- and session settings into the DO block.
EXECUTE q('2020-01-01 18:30Z', '2020-01-02 18:30Z', '2019-12-31 18:30Z', '2020-01-01 18:30Z') \gset r_
EXECUTE q('2019-05-31 18:30Z', '2019-06-01 18:30Z', '2019-05-30 18:30Z', '2019-05-31 18:30Z') \gset e_
SELECT set_config('t.r', :'r_metrics', true), set_config('t.e', :'e_metrics', true) \g /dev/null

DO $$
DECLARE m jsonb; c jsonb; p jsonb; z jsonb;
BEGIN
  m := current_setting('t.r')::jsonb;
  c := m -> 'current'; p := m -> 'previous';
  IF (c ->> 'orders')::int <> 7            THEN RAISE EXCEPTION 'metrics: current.orders = %', c ->> 'orders'; END IF;
  IF (c ->> 'completed')::int <> 4         THEN RAISE EXCEPTION 'metrics: completed = %', c ->> 'completed'; END IF;
  IF (c ->> 'pending')::int <> 1           THEN RAISE EXCEPTION 'metrics: pending = %', c ->> 'pending'; END IF;
  IF (c ->> 'cancelled')::int <> 2         THEN RAISE EXCEPTION 'metrics: cancelled = %', c ->> 'cancelled'; END IF;
  IF (c ->> 'sales')::numeric <> 1850.50   THEN RAISE EXCEPTION 'metrics: sales = %', c ->> 'sales'; END IF;
  IF (c ->> 'aov')::numeric <> 370.10      THEN RAISE EXCEPTION 'metrics: aov = %', c ->> 'aov'; END IF;
  IF (c ->> 'returns')::int <> 2           THEN RAISE EXCEPTION 'metrics: returns = %', c ->> 'returns'; END IF;
  IF (c ->> 'refund_amount')::numeric <> 250 THEN RAISE EXCEPTION 'metrics: refund_amount = %', c ->> 'refund_amount'; END IF;
  IF (c ->> 'carts')::int <> 2             THEN RAISE EXCEPTION 'metrics: carts = %', c ->> 'carts'; END IF;
  IF (c ->> 'carts_recoverable')::int <> 1 THEN RAISE EXCEPTION 'metrics: carts_recoverable = %', c ->> 'carts_recoverable'; END IF;
  IF (c ->> 'support')::int <> 3           THEN RAISE EXCEPTION 'metrics: support = %', c ->> 'support'; END IF;
  IF (c ->> 'escalated')::int <> 1         THEN RAISE EXCEPTION 'metrics: escalated = %', c ->> 'escalated'; END IF;
  IF (p ->> 'orders')::int <> 1            THEN RAISE EXCEPTION 'metrics: previous.orders = % (boundary order counted twice?)', p ->> 'orders'; END IF;
  IF (p ->> 'sales')::numeric <> 400       THEN RAISE EXCEPTION 'metrics: previous.sales = %', p ->> 'sales'; END IF;
  IF (m #>> '{data_quality,orders_without_customer}')::int < 1 THEN RAISE EXCEPTION 'metrics: orders_without_customer'; END IF;
  IF (m #>> '{data_quality,refunds_without_amount}')::int < 1  THEN RAISE EXCEPTION 'metrics: refunds_without_amount'; END IF;
  IF m ->> 'owner_email' IS DISTINCT FROM 'owner@mock-store.local' THEN RAISE EXCEPTION 'metrics: owner_email = %', m ->> 'owner_email'; END IF;
  IF m #>> '{store,name}' IS NULL          THEN RAISE EXCEPTION 'metrics: store.name missing'; END IF;
  IF jsonb_typeof(m #> '{inventory,out_of_stock}') <> 'array' THEN RAISE EXCEPTION 'metrics: inventory.out_of_stock not an array'; END IF;
  IF jsonb_typeof(m #> '{inventory,low_stock}') <> 'array'    THEN RAISE EXCEPTION 'metrics: inventory.low_stock not an array'; END IF;

  z := current_setting('t.e')::jsonb -> 'current';
  IF (z ->> 'orders')::int <> 0            THEN RAISE EXCEPTION 'metrics: empty orders = %', z ->> 'orders'; END IF;
  IF (z ->> 'sales')::numeric <> 0         THEN RAISE EXCEPTION 'metrics: empty sales = %', z ->> 'sales'; END IF;
  IF z -> 'aov' <> 'null'::jsonb           THEN RAISE EXCEPTION 'metrics: empty aov should be null, got %', z -> 'aov'; END IF;
  IF (z ->> 'refund_amount')::numeric <> 0 THEN RAISE EXCEPTION 'metrics: empty refund_amount = %', z ->> 'refund_amount'; END IF;
END $$;
\echo METRICS TESTS OK
