#!/usr/bin/env bash
# Runs every real-database integration suite of apps/server against disposable
# MariaDB databases (one per suite, created and migrated here). Target shell:
# bash/zsh (macOS, Linux CI); on Windows 11 use WSL or Git Bash.
#
# Required: a MariaDB 11.4 server reachable without a password for TEST_DB_USER
# on 127.0.0.1:TEST_DB_PORT. Never point this at a shared or production server:
# the suites themselves refuse non-local hosts and unexpected database names.
#
# Usage: scripts/ci/run-db-integration-suites.sh [suite-name ...]
set -euo pipefail

HOST="${TEST_DB_HOST:-127.0.0.1}"
PORT="${TEST_DB_PORT:-3306}"
USER_NAME="${TEST_DB_USER:-root}"
case "$HOST" in 127.0.0.1|localhost) ;; *) echo "Refusing non-local host $HOST" >&2; exit 2 ;; esac

SERVER_DIR="$(cd "$(dirname "$0")/../../apps/server" && pwd)"

# name | test file | env var holding the URL | database name
SUITES=(
  "ownership|src/modules/organizer/__tests__/ownership.integration.test.ts|OWNERSHIP_TEST_DATABASE_URL|ofeed_ownership_test"
  "operations|src/modules/operations/__tests__/operations.concurrency.integration.test.ts|OPERATIONS_TEST_DATABASE_URL|ofeed_operations_test"
  "race-office|src/modules/operations/__tests__/race-office.integration.test.ts|RACE_OFFICE_TEST_DATABASE_URL|ofeed_race_office_test"
  "punch|src/modules/punch/__tests__/punch.integration.test.ts|PUNCH_TEST_DATABASE_URL|ofeed_punch_test"
  "start-list|src/modules/start-list/__tests__/start-list.integration.test.ts|START_LIST_TEST_DATABASE_URL|ofeed_start_list_test"
  "slot|src/modules/start-slot-vacancy/__tests__/start-slot-integrity.integration.test.ts|SLOT_TEST_DATABASE_URL|ofeed_slot_test"
  "payment|src/modules/entry/__tests__/entry-payment.integration.test.ts|PAYMENT_TEST_DATABASE_URL|ofeed_payment_test"
  "bank|src/modules/bank/__tests__/bank.integration.test.ts|PAYMENT_TEST_DATABASE_URL|ofeed_payment_test_bank"
  "promo|src/modules/entry/__tests__/promo-code.integration.test.ts|PROMO_TEST_DATABASE_URL|ofeed_promo_test"
  "favorites|src/modules/favorites/__tests__/favorites.integration.test.ts|FAVORITES_TEST_DATABASE_URL|ofeed_payment_test_favorites"
  "idempotency|src/modules/idempotency/__tests__/create-idempotency.integration.test.ts|IDEMPOTENCY_TEST_DATABASE_URL|ofeed_idempotency_test"
  "class-delete|src/modules/class/__tests__/class-delete.integration.test.ts|CLASS_DELETE_TEST_DATABASE_URL|ofeed_class_delete_test"
  "organisation|src/modules/event/__tests__/organisation-name-collation.integration.test.ts|ORGANISATION_TEST_DATABASE_URL|ofeed_organisation_test"
  "live-status|src/modules/live-status/__tests__/live-status.integration.test.ts|LIVE_STATUS_TEST_DATABASE_URL|ofeed_live_test"
  "system-radio|src/modules/system-radio/__tests__/system-radio.integration.test.ts|SYSTEM_RADIO_TEST_DATABASE_URL|ofeed_radio_test"
  "session|src/modules/auth/__tests__/session.integration.test.ts|SESSION_TEST_DATABASE_URL|ofeed_session_test"
)

# TEST_DB_CONTAINER: run the SQL client inside a local Docker container (no client install needed).
mysql_cli() {
  if [ -n "${TEST_DB_CONTAINER:-}" ]; then
    docker exec -i "$TEST_DB_CONTAINER" mariadb -u "$USER_NAME" "$@"
  elif command -v mariadb >/dev/null 2>&1; then
    mariadb -h "$HOST" -P "$PORT" -u "$USER_NAME" --protocol=tcp "$@"
  else
    mysql -h "$HOST" -P "$PORT" -u "$USER_NAME" --protocol=tcp "$@"
  fi
}

selected=("$@")
failed=()
cd "$SERVER_DIR"
for entry in "${SUITES[@]}"; do
  IFS='|' read -r name file var database <<<"$entry"
  if [ "${#selected[@]}" -gt 0 ] && [[ ! " ${selected[*]} " =~ " $name " ]]; then continue; fi
  url="mysql://${USER_NAME}@${HOST}:${PORT}/${database}"
  echo "=== $name ($database)"
  mysql_cli -e "DROP DATABASE IF EXISTS \`$database\`; CREATE DATABASE \`$database\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
  DATABASE_URL="$url" pnpm exec prisma migrate deploy >/dev/null
  if ! env "$var=$url" pnpm exec vitest run "$file"; then failed+=("$name"); fi
  mysql_cli -e "DROP DATABASE IF EXISTS \`$database\`"
done

if [ "${#failed[@]}" -gt 0 ]; then
  echo "FAILED suites: ${failed[*]}" >&2
  exit 1
fi
echo "All database integration suites passed."
