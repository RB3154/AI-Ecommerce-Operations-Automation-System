-- Module 4b end-to-end test carts (and one test order). Run as the admin user, ONLY after asking:
--   Bash:       docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce < tests/module-4/e2e-carts.sql
--   PowerShell: Get-Content -Raw tests/module-4/e2e-carts.sql | docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce
-- Test-only ids: checkout ids 3300009101-07, order #T4101. All is_simulated. Times are relative to NOW, so a run
-- of "Module 4b · Recovery check" right after this gives the results below. Safe to re-run: existing ids are skipped.
--   3300009101  Priya, left 25 h ago, no reminder yet       -> reminder 1 (email)
--   3300009102  Rohan, left 49 h ago, reminder 1 sent 25 h ago -> reminder 2 (email, different opening)
--   3300009103  Arjun, left 26 h ago, bought #T4101 2 h ago -> recovered, no email
--   3300009104  Kavya, left 25 h ago, did NOT tick "email me" -> cancelled, no email
--   3300009105  Vikram, left 4 days ago                    -> exhausted, no email
--   3300009107  guest shopper (not a customer), 25 h ago    -> reminder 1 (email)
-- The 4a e2e cart 3300009150 (Neha, left today) is not due yet and stays pending.
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO abandoned_carts (checkout_id, customer_id, cart_value, currency, cart_items, recovery_url, recovery_status,
                             recovery_attempts, last_contacted_at, next_follow_up_at, checkout_data, is_simulated,
                             created_at, updated_at, accepts_marketing)
SELECT t.checkout_id,
       (SELECT id FROM customers WHERE lower(email) = t.email AND NOT t.guest),
       (SELECT sum((li ->> 'quantity')::int * (li ->> 'price')::numeric) FROM jsonb_array_elements(t.items) li),
       'INR', t.items, 'https://mock-store.local/checkouts/recover/test-' || t.checkout_id,
       t.status, t.attempts,
       CASE WHEN t.contacted_hours IS NULL THEN NULL ELSE now() - make_interval(hours => t.contacted_hours) END,
       now() - interval '1 hour',
       jsonb_build_object('email', t.email, 'first_name', t.first_name, 'source', 'e2e-test'),
       true, now() - make_interval(hours => t.hours_ago), now() - make_interval(hours => t.hours_ago), t.consent
FROM (VALUES
  (3300009101, 'priya.sharma@example.com', false, 'Priya', 25, 'pending', 0, NULL::int, true,
   '[{"product_id":"8000000005","sku":"FTW-RS-005","title":"Stride Lite Running Shoes","quantity":1,"price":2499}]'::jsonb),
  (3300009102, 'rohan.gupta@example.com', false, 'Rohan', 49, 'contacted', 1, 25, true,
   '[{"product_id":"8000000012","sku":"FIT-SW-012","title":"Fitness Smartwatch","quantity":1,"price":7499},
     {"product_id":"8000000015","sku":"ACC-SK-015","title":"Running Socks (3-pack)","quantity":2,"price":449}]'::jsonb),
  (3300009103, 'arjun.mehta@example.com', false, 'Arjun', 26, 'pending', 0, NULL, true,
   '[{"product_id":"8000000008","sku":"FTW-SN-008","title":"Everyday Sneakers","quantity":1,"price":1999}]'::jsonb),
  (3300009104, 'kavya.reddy@example.com', false, 'Kavya', 25, 'pending', 0, NULL, false,
   '[{"product_id":"8000000008","sku":"FTW-SN-008","title":"Everyday Sneakers","quantity":1,"price":1999}]'::jsonb),
  (3300009105, 'vikram.singh@example.com', false, 'Vikram', 96, 'pending', 0, NULL, true,
   '[{"product_id":"8000000005","sku":"FTW-RS-005","title":"Stride Lite Running Shoes","quantity":1,"price":2499}]'::jsonb),
  (3300009107, 'guest.shopper@example.org', true, NULL, 25, 'pending', 0, NULL, true,
   '[{"product_id":"8000000015","sku":"ACC-SK-015","title":"Running Socks (3-pack)","quantity":2,"price":449}]'::jsonb)
) AS t(checkout_id, email, guest, first_name, hours_ago, status, attempts, contacted_hours, consent, items)
ON CONFLICT (checkout_id) DO NOTHING;

-- Rohan's reminder 1 (sent 25 hours ago), so reminder 2 can be written differently.
INSERT INTO abandoned_cart_messages (cart_id, attempt_number, status, writer, subject, body, created_at, sent_at)
SELECT id, 1, 'sent', 'template', 'You left something in your cart',
       E'Hi Rohan, it looks like you left a few things in your cart. They''re saved for you whenever you''re ready.\n\nYour cart:\n- Fitness Smartwatch × 1: ₹7,499\n- Running Socks (3-pack) × 2: ₹898\nTotal: ₹8,397\n\nStride & Sound support',
       now() - interval '25 hours', now() - interval '25 hours'
FROM abandoned_carts WHERE checkout_id = 3300009102
ON CONFLICT (cart_id, attempt_number) DO NOTHING;

-- Arjun bought 2 hours ago (no checkout link, like the mock orders): his cart must become recovered.
INSERT INTO orders (shopify_order_id, order_number, customer_id, total_amount, payment_status, fulfillment_status,
                    order_data, is_simulated, created_at)
SELECT 9900004101, '#T4101', id, 1999, 'paid', 'unfulfilled',
       '{"order_number": "#T4101", "email": "arjun.mehta@example.com", "line_items": [{"sku": "FTW-SN-008", "title": "Everyday Sneakers", "quantity": 1, "price": 1999}]}'::jsonb,
       true, now() - interval '2 hours'
FROM customers WHERE lower(email) = 'arjun.mehta@example.com'
ON CONFLICT (shopify_order_id) DO NOTHING;

COMMIT;
