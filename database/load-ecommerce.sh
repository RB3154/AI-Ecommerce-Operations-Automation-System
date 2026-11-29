#!/bin/bash
# (Re)builds ONLY the "ecommerce" business database: drop -> create -> schema -> seed -> grants.
# n8n's own database (workflows, credentials) is not touched.
#
# Reset business data at any time with:
#   docker compose exec postgres bash /database/load-ecommerce.sh
set -euo pipefail

PSQL="psql -v ON_ERROR_STOP=1 --username $POSTGRES_USER"

echo ">> Recreating database: ecommerce"
$PSQL --dbname postgres -c "DROP DATABASE IF EXISTS ecommerce WITH (FORCE);"
$PSQL --dbname postgres -c "CREATE DATABASE ecommerce;"
$PSQL --dbname postgres -c "REVOKE ALL ON DATABASE ecommerce FROM PUBLIC;"

echo ">> Applying schema.sql"
$PSQL --dbname ecommerce -f /database/schema.sql

echo ">> Applying seed.sql (mock data from /mock-data)"
$PSQL --dbname ecommerce -f /database/seed.sql

echo ">> Granting least-privilege access to ecommerce_app"
$PSQL --dbname ecommerce <<'EOSQL'
GRANT CONNECT ON DATABASE ecommerce TO ecommerce_app;
GRANT USAGE ON SCHEMA public TO ecommerce_app;
-- No DELETE, TRUNCATE or DDL: workflows may only read, insert and update business records
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO ecommerce_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ecommerce_app;
EOSQL

echo ">> ecommerce database ready"
