#!/bin/bash
# Runs ONCE, automatically, the first time the Postgres container starts with an empty volume.
# 1. Creates the two application roles (least privilege)
# 2. Creates the "n8n" database (n8n's internal storage)
# 3. Builds the "ecommerce" business database (schema + seed) via load-ecommerce.sh
set -euo pipefail

echo ">> Creating roles and the n8n database"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
     -v n8n_pw="$N8N_DB_PASSWORD" -v app_pw="$ECOMMERCE_DB_PASSWORD" <<'EOSQL'
CREATE ROLE n8n_internal LOGIN PASSWORD :'n8n_pw';
CREATE DATABASE n8n OWNER n8n_internal;
REVOKE ALL ON DATABASE n8n FROM PUBLIC;

CREATE ROLE ecommerce_app LOGIN PASSWORD :'app_pw';
EOSQL

bash /database/load-ecommerce.sh
