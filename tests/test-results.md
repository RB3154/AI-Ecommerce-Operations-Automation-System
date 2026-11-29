# Test Results

## Phase 1: Foundation (run 2026-11-29)

Environment: Docker 29.9.3, Compose v5.7.1, postgres:16-alpine (16.16), n8n 2.49.8, qdrant v1.20.2, mailpit v1.34.0.
DB tests ran **as `ecommerce_app`** (the role the workflows use), over TCP with password auth.

| # | Test | Expected | Result |
|---|---|---|---|
| 1 | All 12 tables + `product_stock_status` view exist | present | ✅ Pass |
| 2 | Seed row counts match the mock-data JSON | 8 customers, 15 products, 10 orders, 3 carts, 15 inventory logs, 5 settings | ✅ Pass |
| 3 | Stock rule | 3 low_stock (Dumbbells 3/5, Headphones 5/10, Stride Max 8/10), 2 out_of_stock | ✅ Pass |
| 4 | Order totals calculated from line items | e.g. #1002 = 2,499 + 2×449 = 3,397 | ✅ Pass |
| 5 | Abandoned carts seeded with follow-up times | 3 carts, all due | ✅ Pass |
| 6a | Plain duplicate order insert | unique-violation error | ✅ Pass |
| 6b | `ON CONFLICT DO NOTHING RETURNING` on duplicate | 0 rows (= "already processed") | ✅ Pass |
| 6c | Same webhook ID twice in `processed_events` | 1st: is_first_delivery=t; 2nd: count=2, is_first_delivery=f | ✅ Pass |
| 6d | Same email in different case | unique-violation error | ✅ Pass |
| 7 | App role tries DELETE / DROP | permission denied | ✅ Pass |
| 8 | Approved refund without an amount | check-constraint violation | ✅ Pass |
| 9 | Reset script rebuilds `ecommerce` only | ecommerce reseeded; n8n's 180 internal tables untouched | ✅ Pass |
| 10 | n8n, Mailpit, Qdrant health endpoints from host | HTTP 200 | ✅ Pass |

### Issues found and fixed
- `POSTGRES_ADMIN_USER=pg_admin` was rejected because Postgres reserves the `pg_` prefix. Renamed to `db_admin`.
- In Git Bash, `docker compose exec ... /database/load-ecommerce.sh` was rewritten into a Windows path. Documented the `MSYS_NO_PATHCONV=1` workaround (PowerShell is not affected).

### Not yet tested (needs the user)
- Creating the n8n owner account and the `Ecommerce DB` / `Mailpit SMTP` credentials in the n8n UI.
