#!/usr/bin/env bash
# Upgrade test (ADR 0034): applies the migrations that exist on develop, loads
# a populated legacy fixture, applies the new migrations and verifies data
# preservation, the owner backfill and that applied migration checksums did not
# change. Target shell: bash/zsh (macOS, Linux CI); use WSL or Git Bash on Windows 11.
#
# Env: TEST_DB_HOST (127.0.0.1), TEST_DB_PORT (3306), TEST_DB_USER (root),
#      TEST_DB_CONTAINER (optional: run the SQL client inside this container),
#      UPGRADE_BASE_MIGRATIONS (space separated names applied before the fixture;
#      default: every migration older than 20261225100000).
set -euo pipefail

HOST="${TEST_DB_HOST:-127.0.0.1}"; PORT="${TEST_DB_PORT:-3306}"; USER_NAME="${TEST_DB_USER:-root}"
case "$HOST" in 127.0.0.1|localhost) ;; *) echo "Refusing non-local host $HOST" >&2; exit 2 ;; esac
DB="ofeed_upgrade_test"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SERVER="$ROOT/apps/server"
FIRST_NEW="20261225100000_event_ownership_single_source"

sql() {
  if [ -n "${TEST_DB_CONTAINER:-}" ]; then docker exec -i "$TEST_DB_CONTAINER" mariadb -u "$USER_NAME" "$@"
  elif command -v mariadb >/dev/null 2>&1; then mariadb -h "$HOST" -P "$PORT" -u "$USER_NAME" --protocol=tcp "$@"
  else mysql -h "$HOST" -P "$PORT" -u "$USER_NAME" --protocol=tcp "$@"; fi
}
q() { sql -N -B "$DB" -e "$1"; }
fail=0
expect() { # description, expected, actual
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'" >&2; fail=1; fi
}

WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/old"
for dir in "$SERVER"/prisma/migrations/*/; do
  name="$(basename "$dir")"
  if [[ "$name" < "$FIRST_NEW" ]]; then cp -R "$dir" "$WORK/old/$name"; fi
done
cp "$SERVER/prisma/migrations/migration_lock.toml" "$WORK/old/"
# prisma.config.ts is the supported way to point migrate at another folder.
sed "s#path: 'prisma/migrations'#path: '$WORK/old'#; s#schema: 'prisma/schema.prisma'#schema: '$SERVER/prisma/schema.prisma'#" \
  "$SERVER/prisma.config.ts" > "$SERVER/prisma.upgrade.config.ts"
trap 'rm -rf "$WORK" "$SERVER/prisma.upgrade.config.ts"' EXIT

sql -e "DROP DATABASE IF EXISTS \`$DB\`; CREATE DATABASE \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
export DATABASE_URL="mysql://${USER_NAME}@${HOST}:${PORT}/${DB}"
cd "$SERVER"

echo "== stage 1: develop schema"
pnpm exec prisma migrate deploy --config prisma.upgrade.config.ts >/dev/null
sql "$DB" < "$ROOT/scripts/ci/fixtures/pre-ownership-seed.sql"
before="$(q "SELECT migration_name, checksum FROM _prisma_migrations ORDER BY migration_name")"
counts_before="$(q "SELECT (SELECT COUNT(*) FROM Event),(SELECT COUNT(*) FROM User),(SELECT COUNT(*) FROM Competitor),(SELECT COUNT(*) FROM Entry),(SELECT COUNT(*) FROM Course),(SELECT COUNT(*) FROM Class)")"

echo "== stage 2: new migrations"
pnpm exec prisma migrate deploy >/dev/null
after="$(q "SELECT migration_name, checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name")"
expect "applied migration checksums unchanged" "$before" "$(echo "$after" | grep -F -x -f <(echo "$before") || true)"
counts_after="$(q "SELECT (SELECT COUNT(*) FROM Event),(SELECT COUNT(*) FROM User),(SELECT COUNT(*) FROM Competitor),(SELECT COUNT(*) FROM Entry),(SELECT COUNT(*) FROM Course),(SELECT COUNT(*) FROM Class)")"
expect "events, users, competitors, entries, courses, classes preserved" "$counts_before" "$counts_after"

owner() { q "SELECT COALESCE(GROUP_CONCAT(m.userId ORDER BY m.userId),'') FROM EventMember m JOIN EventMemberRole r ON r.memberId=m.id WHERE m.eventId='$1' AND r.role='OWNER'"; }
review() { q "SELECT COALESCE(GROUP_CONCAT(reason),'') FROM EventOwnershipReview WHERE eventId='$1'"; }
expect "e1 creator becomes the owner" "9001" "$(owner up-e1)"
expect "e1 no review row" "" "$(review up-e1)"
expect "e2 existing owner unchanged" "9002" "$(owner up-e2)"
expect "e2 director kept" "1" "$(q "SELECT COUNT(*) FROM EventMember m JOIN EventMemberRole r ON r.memberId=m.id WHERE m.eventId='up-e2' AND m.userId=9003 AND r.role='EVENT_DIRECTOR'")"
expect "e3 without creator is never assigned" "" "$(owner up-e3)"
expect "e3 queued for review" "NO_CREATOR" "$(review up-e3)"
expect "e4 deleted owner removed" "" "$(owner up-e4)"
expect "e4 queued for review" "OWNER_DELETED" "$(review up-e4)"
expect "e5 exactly one owner (oldest role id kept)" "9001" "$(owner up-e5)"
expect "e5 second owner demoted, not removed" "EVENT_DIRECTOR" "$(q "SELECT r.role FROM EventMemberRole r WHERE r.id='r-e5-b'")"
expect "e6 unverified creator keeps ownership" "9005" "$(owner up-e6)"
expect "historical creator (also a deleted one) preserved as createdById" "9001,9002,,9004,9001,9005" "$(q "SELECT GROUP_CONCAT(COALESCE(createdById,'') ORDER BY id) FROM Event")"
expect "dataEpoch and authorityEpoch default to 1" "1" "$(q "SELECT COUNT(DISTINCT CONCAT(dataEpoch,'-',authorityEpoch)) FROM Event WHERE dataEpoch=1 AND authorityEpoch=1")"
expect "second owner rejected by the unique guard" "1" "$(q "INSERT INTO EventMemberRole (id, memberId, role, ownerEventId) VALUES ('dup','m-e2-director','OWNER','up-e2')" 2>/dev/null && echo 0 || echo 1)"

echo "== drift check"
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code >/dev/null \
  && echo "ok   no schema drift" || { echo "FAIL schema drift" >&2; fail=1; }

sql -e "DROP DATABASE IF EXISTS \`$DB\`"
exit "$fail"
