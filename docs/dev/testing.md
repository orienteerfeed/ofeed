# Testing strategy

Run the narrowest meaningful checks for the changed area, then broaden only when
failures or cross-workspace impact justify it. Report checks that could not run.

## Layers

| Layer             | What to verify                                                                  | Dependencies                                                                             |
| ----------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Unit / validation | Domain calculations, allowed inputs, fee and eligibility edge cases             | Pure fixtures; no live provider calls                                                    |
| Service           | Authorization, query semantics, transaction boundaries, status and availability | Mock Prisma/provider boundaries where appropriate; mocks do not prove database isolation |
| API contract      | OpenAPI fields/errors, GraphQL execution and intentional schema changes         | Test app and controlled fixtures                                                         |
| Component         | Rendering, forms, localized validation and user interactions                    | Testing Library and controlled network responses                                         |
| Browser           | Critical user journeys, navigation, auth and checkout                           | Running API, test data/accounts and browser binaries                                     |
| Deployment        | Helm/image/migration delivery contract                                          | Existing checks in CI and `scripts/delivery`                                             |

Mock external email, storage, federation and timing services in deterministic
unit/service tests. Do not mock the business rule under test. Use a disposable
database when actual constraints, locking or concurrency need verification;
never run destructive fixtures against production.

## Commands from repository root

```bash
pnpm --filter ./apps/server test
pnpm --filter ./apps/client test
pnpm --filter ./apps/board test:unit
pnpm --filter ./apps/server exec vitest run src/config/__tests__/openapi-doc.test.ts
pnpm --filter ./apps/client e2e
pnpm --filter ./apps/board test:e2e
```

Server `test` and type-check scripts regenerate Prisma first. For a focused
`exec vitest` run on a fresh checkout, prepare generated files and shared builds
first. Root [package.json](../../package.json) defines aggregate `pnpm lint`,
`pnpm type-check`, `pnpm type-check:graphql`, `pnpm test` and `pnpm build`;
[CI](../../.github/workflows/ci.yaml) is the current automated gate.

## UI setup and artifacts

Client browser setup signs in with `E2E_USER_EMAIL` / `E2E_USER_PASSWORD`
(fallbacks exist for local tests); provide a matching test account and running
API. The Playwright web-server configuration starts the frontend, not the full
backend. Board CI uses a preview server, so prepare its build before browser
tests. Consult each workspace's Playwright config for exact projects and
startup. Keep screenshots, traces and authentication state out of commits and
shared artifacts if they contain secrets or personal data.

## Coverage and regressions

No repository-wide numeric coverage threshold is established here. The client
reports coverage over all of `src` (`pnpm --filter ./apps/client test:coverage`);
the rebranding work brought it to about 90 % lines. Prioritize
meaningful regressions for security, money, imports and concurrent availability.
Use feature specs to name scenarios and gaps rather than claiming a coverage
percentage proves correctness. For documentation-only changes, check formatting,
local link targets, filename case and whitespace; app suites are usually
unnecessary.

## Punch concurrency integration tests

Punch integration tests are opt-in. Prepare a disposable local MariaDB database
named `ofeed_punch_test` (or `ofeed_punch_test_*`) with the current schema and
migrations, then run directly, bypassing task caching:

```bash
PUNCH_TEST_DATABASE_URL='mysql://test-user:test-password@127.0.0.1:3306/ofeed_punch_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/punch/__tests__/punch.integration.test.ts
```

Use the engine the project targets (`mariadb:11.4`, see `compose.mysql.yaml`).
A throwaway container keeps the shared `mysql` service and its `ofeed` database
out of the run (zsh/bash; PowerShell users replace `$(...)` with a variable):

```bash
docker run -d --rm --name ofeed-punch-test-db -p 127.0.0.1:13379:3306 \
  -e MARIADB_ROOT_PASSWORD="$(openssl rand -hex 16)" -e MARIADB_DATABASE=ofeed_punch_test \
  mariadb:11.4 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
# Apply migrations with the same URL as DATABASE_URL (`prisma migrate deploy`
# in apps/server), run the suite, then `docker stop ofeed-punch-test-db`.
```

The migration `20261113130000_registration_follows` uses `MD5()` and fails on
the `mysql:latest` image, so do not substitute it for MariaDB.

The suite refuses non-local databases and other database names, creates
synthetic fixtures and removes them after each test. It verifies
cross-connection locking, retry and physical uniqueness, atomic rollback,
pending assignment, timing/status precedence, snapshots and deletion. Default
server tests skip this suite when the variable is absent. Never point this suite
at a production or shared development database. Prisma generation and applying
migrations are separate prerequisites.

## Start list integration tests

Opt-in like the punch suite: a disposable local MariaDB named
`ofeed_start_list_test` (or `ofeed_start_list_test_*`) with current migrations.
It covers the JSON columns, publication, the lock, concurrent draws and
publications, and rollback.

```bash
START_LIST_TEST_DATABASE_URL='mysql://test-user:test-password@127.0.0.1:13384/ofeed_start_list_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/start-list
```

## Ownership, offline concurrency and upgrade tests (ADR 0034)

`scripts/ci/run-db-integration-suites.sh` creates one disposable MariaDB
database per real-database suite (ownership, offline operations, race office,
punches, start lists, slots, payments, bank, promo codes, favorites,
idempotency, class delete, organisation collation, live status, system radio,
sessions), migrates it, runs the suite and drops the database. It refuses any
host except `127.0.0.1`/`localhost`. Pass suite names to run a subset. Target
shell: bash or zsh (macOS, Linux); on Windows 11 use WSL or Git Bash.

```bash
docker run -d --name ofeed-test-db -p 13380:3306 -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 mariadb:11.4
TEST_DB_CONTAINER=ofeed-test-db TEST_DB_PORT=13380 scripts/ci/run-db-integration-suites.sh
TEST_DB_CONTAINER=ofeed-test-db TEST_DB_PORT=13380 scripts/ci/test-migration-upgrade.sh
```

Without `TEST_DB_CONTAINER` the script uses a local `mariadb` or `mysql`
client. `scripts/ci/test-migration-upgrade.sh` applies the migrations of
the immutable pre-MVP develop commit `bbeeed4158ddb5416b6d385d8d7f0e5833d8fc2b`
(the parent before PR #737). An optional `UPGRADE_BASE_REF` can select another
compatible historical ref; the script rejects a baseline that already contains
MVP migrations or differs from applied migration files. CI checks out full
history and uses this pinned baseline even after the merge. It loads a
populated fixture of the pre-MVP develop schema
(`scripts/ci/fixtures/pre-ownership-seed.sql`), applies the branch's earlier
migrations, adds membership variants
(`scripts/ci/fixtures/pre-ownership-members.sql`), applies the ownership
migrations, runs the idempotent reconcile script twice and
checks preservation, the owner backfill, review rows, duplicate-owner demotion,
unchanged checksums of applied migrations and schema drift. Both scripts run in
`.github/workflows/verify-mariadb-migrations.yaml` on MariaDB 11.4 and latest.

## Race office integration tests

Opt-in like the punch suite: a disposable local MariaDB named
`ofeed_race_office_test` (or `ofeed_race_office_test_*`) with current migrations.
It covers desk transactions with start slots and repeated requests, two desks taking
one slot, and refunds with the cash desk closing.

```bash
RACE_OFFICE_TEST_DATABASE_URL='mysql://test-user:test-password@127.0.0.1:13385/ofeed_race_office_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/operations
```

## Payment concurrency integration tests

Payment integration tests require a disposable local MariaDB database named
`ofeed_payment_test` (or `ofeed_payment_test_*`) with current migrations
applied. The suite rejects non-local hosts and other database names. It creates
synthetic fixtures and removes them after each test; default server tests skip
it.

```bash
PAYMENT_TEST_DATABASE_URL='mysql://test-user:test-password@127.0.0.1:13381/ofeed_payment_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/entry/__tests__/entry-payment.integration.test.ts
```

The suite verifies concurrent payments and retries, races with manual updates
and repricing, currency protection, atomic rollback, report filters and database
constraints. Never point it at a shared or production database. Prisma
generation and migration deployment to the disposable database are separate
prerequisites.

## Create idempotency concurrency tests

Use a disposable local MariaDB database named `ofeed_idempotency_test` (or
`ofeed_idempotency_test_*`) with the current migrations. The suite rejects other
hosts/database names, removes its synthetic fixtures and is skipped by default.
It checks cross-connection serialization, durable replay, atomic rollback and
expired key reuse.

```bash
IDEMPOTENCY_TEST_DATABASE_URL='mysql://root@127.0.0.1:13382/ofeed_idempotency_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/idempotency/__tests__/create-idempotency.integration.test.ts
```

## Device-session integration tests

Use an explicitly opted-in disposable local MariaDB database named
`ofeed_session_test` or `ofeed_session_test_*`, with repository migrations
applied:

```sh
SESSION_TEST_DATABASE_URL='mysql://test-user:test-password@127.0.0.1:3306/ofeed_session_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/auth/__tests__/session.integration.test.ts
```

The suite verifies signin, GraphQL cookie delivery, refresh concurrency/replay,
expiry, device ownership, password changes/reset and account deletion. Browser
tests establish a fresh session per context: never reuse saved rotating refresh
cookies across independent or parallel contexts. Native outbox and
secure-storage checks belong to the external Electron/Expo applications.

## Start slot concurrency tests

Use a disposable local MariaDB database named `ofeed_slot_test` or
`ofeed_slot_test_*`, with existing migrations applied. Other hosts/database
names are rejected; the suite removes its synthetic fixtures and is skipped by
default.

```bash
SLOT_TEST_DATABASE_URL='mysql://root@127.0.0.1:13383/ofeed_slot_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/start-slot-vacancy/__tests__/start-slot-integrity.integration.test.ts
```

Verifies independent connections racing for the same slot through order
creation, order edits, competitor creation/PUT and processing; also rollback,
cancellation, class-only PUT semantics and shared times outside StartList. Never
use a shared or production database.

## System radio inventory integration tests

Use an explicitly opted-in disposable local MariaDB database named
`ofeed_radio_test`, with all repository migrations applied:

```bash
SYSTEM_RADIO_TEST_DATABASE_URL='mysql://root@127.0.0.1:13405/ofeed_radio_test' \
  pnpm --filter ./apps/server exec vitest run src/modules/system-radio/__tests__/system-radio.integration.test.ts
```

The suite rejects remote hosts and other database names, creates synthetic
fixtures and removes them afterward. It verifies exclusive assignment,
concurrent identity reservation, event history isolation, collection scopes,
timeout/outage closure, admin authorization and stale worker rejection. Native
loading is mocked; real hardware acceptance remains separate.

Browser lifecycle regressions are in `apps/client/e2e/system-devices.spec.ts`,
with real admin/event components and a deterministic GraphQL fixture. They cover
desktop and mobile registration, assignment, start/stop, reuse, archive/restore
and readonly event controls. They do not start a native receiver.

## Native YAROC package acceptance

Install optional dependencies on a supported platform, then run this suite
directly so cached task output cannot stand in for native acceptance:

```bash
TZ=UTC YAROC_NATIVE_TEST=1 pnpm --filter ./apps/server exec vitest run src/modules/yaroc/__tests__/yaroc.native.integration.test.ts --maxWorkers=1
TZ=Europe/Prague YAROC_NATIVE_TEST=1 pnpm --filter ./apps/server exec vitest run src/modules/yaroc/__tests__/yaroc.native.integration.test.ts --maxWorkers=1
```

The test loads the normal `@lukasp47/yaroc` entry point and sends a fixed
reference SPORTident packet through a minimal localhost MQTT fixture. It
verifies both +02:00 and -05:00 as actual UTC instants, start/stop cleanup, and
the current rejection of IANA timezone names. It does not use production brokers
or hardware. Default tests skip this suite; opting in on an unsupported/missing
native install fails rather than silently skipping. Current runtime acceptance
covers macOS ARM64 and Linux ARM64 on Node.js 24.15.0.
