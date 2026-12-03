#!/usr/bin/env bash
# Runs a SQL test against a workflow query, as ecommerce_app (the role n8n uses), inside a transaction
# that is ALWAYS rolled back, so fixtures never stay in the database.
#
#   bash tests/module-7/run-sql-test.sh <query.sql> <test.sql> [param types]
#
# The query becomes a prepared statement named q (n8n's $1, $2 ... are its parameters), then the
# test file runs: it inserts fixtures, EXECUTEs q and raises an exception on any wrong value.
# Default param types: timestamptz,timestamptz,timestamptz,timestamptz
set -euo pipefail
cd "$(dirname "$0")/../.."

QUERY_FILE="$1"
TEST_FILE="$2"
TYPES="${3:-timestamptz,timestamptz,timestamptz,timestamptz}"

{
  echo "BEGIN;"
  echo "PREPARE q($TYPES) AS"
  # drop comment-only lines and the final semicolon
  awk '!/^[[:space:]]*--/ { l[n++] = $0 }
       END { while (n > 0 && l[n-1] ~ /^[[:space:]]*$/) n--; sub(/;[[:space:]]*$/, "", l[n-1]); for (i = 0; i < n; i++) print l[i] }' "$QUERY_FILE"
  echo ";"
  cat "$TEST_FILE"
  echo "ROLLBACK;"
} | docker compose exec -T postgres sh -c \
  'PGPASSWORD="$ECOMMERCE_DB_PASSWORD" psql -h localhost -U ecommerce_app -d ecommerce -v ON_ERROR_STOP=1 -q -f -'
