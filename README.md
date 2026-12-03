# OFeed

[![Nodejs Version](https://img.shields.io/badge/node.js-24.15.0%20LTS-green.svg)](https://nodejs.org/)
[![CI](https://github.com/orienteerfeed/ofeed/actions/workflows/ci.yaml/badge.svg)](https://github.com/orienteerfeed/ofeed/actions/workflows/ci.yaml)
[![License](https://img.shields.io/badge/license-GPLv3-blue.svg)](LICENSE)
[![GitHub Stars](https://img.shields.io/github/stars/orienteerfeed/ofeed?label=GitHub%20Stars)](https://github.com/orienteerfeed/ofeed/stargazers)

OrienteerFeed (OFeed) is a monorepo web platform for orienteering event data, combining REST + GraphQL APIs, real-time event workflows, and a modern React frontend.

⭐ Star us on GitHub — it motivates us a lot!

[![](https://dcbadge.limes.pink/api/server/https://discord.gg/YWURC23tHZ)](https://discord.gg/YWURC23tHZ)

## Development deployment

Successful pushes to `develop` run CI and deploy the exact build to
`https://dev.ofeed.live` with API at `https://api.dev.ofeed.live`. Publication
uses image digests and a versioned Helm chart, then updates the GitOps
`deploy/dev` branch. See [deployment setup](docs/DEPLOYMENT_ARGOCD.md) for the
required SSH deploy key, read-only Argo CD token and environment prerequisites.
Stable releases continue to use `main` and `vX.Y.Z` tags. To publish an RC, run
the **Release** workflow manually on `develop` after CI succeeds on that commit,
and choose the intended release type. This publishes a GitHub prerelease with a
`vX.Y.Z-rc.N` tag without replacing the stable release. Keep the release type
consistent for candidates of the same version. The regular dev deploy still
uses its commit-specific images; RC tags do not run the stable image publishing
workflow or deploy to production.

To protect these tags, configure separate GitHub tag rulesets for `v*-rc.*`
and `v*` excluding `v*-*`. Protect both from updates and deletions. Before
restricting tag creation, verify the release token's identity and grant the
intended release actor a bypass for creation only, in a separate ruleset, so
existing tags stay protected. Tag patterns do not establish which branch a
commit comes from; the Release workflow enforces that separation.

## How It Works

This application is like a digital hub for all things related to orienteering events. It serves as a one-stop platform where you can get details about various events, the classes offered at these events, and the competitors participating in them. It provides these services through a web server and is capable of communicating using both RESTful APIs and GraphQL, which are two ways of fetching data from a server.

## Localization
We are using [Weblate](https://hosted.weblate.org/projects/ofeed/) free localization hosting, thanks to [weblate.org](https://weblate.org/) and Michal Čihař.

[![Translation status](https://hosted.weblate.org/widget/ofeed/multi-auto.svg)](https://hosted.weblate.org/engage/ofeed/)

## Tech Stack

- Client: Vite + React + TypeScript
- Board: Vue 3 + Vite + TypeScript
- Server: Hono + TypeScript + GraphQL Yoga + Pothos + Prisma (MariaDB adapter)
- UI: shadcn/ui + Tailwind CSS
- Data and Routing: TanStack Query + TanStack Router
- i18n: i18next + react-i18next
- Monorepo: pnpm workspaces + Turborepo
- Shared: `@repo/shared` (shared schemas/types)

## Documentation

The [user notification inbox](docs/specs/user-notifications.md) informs event
owners of new entry orders and received payments. The bell and `/notifications`
share read state across devices and retain history for 90 days. Live updates use
the existing Redis fan-out, with periodic database reconciliation as a fallback.

[Competitor favorites](docs/specs/competitor-favorites.md) are available through
desktop stars and by tapping a competitor's name on mobile. The event page
shows Favorites among the event actions once a competitor is selected.
Signed-in spectators save their selection across devices and receive observed
start/radio/finish/readout and result changes in the inbox. Guests keep their
selection locally in the browser.

Registered athlete selections also [persist across events](docs/specs/registration-follows.md)
by registration number and source. Manage them under Profile → Following, where
following can be paused, resumed or cancelled. Resuming sends only future changes.

Start with the [documentation index](docs/README.md) for product scope,
architecture decisions, feature specs, API contracts, development and operations.
Agents start at [AGENTS.md](AGENTS.md); Claude Code imports the same entry point
through [CLAUDE.md](CLAUDE.md).
See [autonomous development](docs/dev/autonomous-development.md) for Git/GitHub
permissions, worktrees and the remaining approval boundaries.

## Repository Layout

```text
apps/
  board/     # Vite + Vue event board application
  client/    # Vite + React application
  server/    # Hono + Prisma API
packages/
  shared/    # shared schemas/types
  commentator/ # browser winner announcer (gong + voice) shared by client and board
```

## Requirements

- Node.js version pinned in `.nvmrc` (`24.15.0`)
- pnpm `>=11.0.0` (pinned via `packageManager` to `11.4.0`)

Keep Zod dependency versions aligned in `packages/shared`, `apps/client`, and
`apps/server` so shared schemas and the server's OpenAPI integration use compatible
types. Update all three manifests and regenerate `pnpm-lock.yaml` together when
upgrading Zod.

Use nvm to install and activate the exact Node.js version from `.nvmrc`:

```bash
nvm install
nvm use
```

Use Corepack:

```bash
corepack enable
corepack use pnpm@11.4.0
pnpm -v
```

## Quick Start (Local Development)

```bash
git clone https://github.com/orienteerfeed/ofeed.git
cd ofeed
pnpm setup:dev
```

`pnpm setup:dev`:

- installs dependencies
- creates `apps/server/.env` from `apps/server/.env.example` (if missing)
- creates `apps/client/.env` from `apps/client/.env.example` (if missing)
- creates `apps/board/.env` from `apps/board/.env.example` (if missing)

Then run:

```bash
docker compose -f compose.mysql.yaml up -d mysql
pnpm db:generate
pnpm db:migrate
pnpm dev
```

On Windows shells that do not support POSIX-style environment assignments, use
the Windows aliases:

```powershell
pnpm dev:win
```

Run the board only when needed:

```bash
pnpm dev:board
```

On Windows:

```powershell
pnpm dev:board:win
```

Default local URLs:

- Client: `http://localhost:3000`
- API: `http://localhost:3001`
- Board dev server: `http://localhost:5173` when started with `pnpm dev:board`
- GraphQL: `http://localhost:3001/graphql`
- OpenAPI JSON: `http://localhost:3001/doc`
- API Reference UI: `http://localhost:3001/reference`
- Liveness: `http://localhost:3001/healthz`
- Readiness: `http://localhost:3001/readyz`
- Metrics (Prometheus): `http://localhost:3001/metrics`

### UI testing with Playwright MCP

The root `.mcp.json` configures Playwright MCP to connect to an existing Chromium
browser at `http://localhost:9222`. Start the application with `pnpm dev` and
launch Chrome with remote debugging enabled. On macOS:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/.ofeed-playwright-chrome"
```

Reload the MCP configuration in your MCP client, then use the Playwright tools
to open `http://localhost:3000` and test the UI. The separate Chrome profile
persists browser state between sessions.

## Development Commands (Root)

- `pnpm setup:dev` - bootstrap local dev environment
- `pnpm dev` - run client + server in parallel via Turborepo
- `pnpm dev:win` - Windows-friendly client + server dev command
- `pnpm dev:board` - run only the board app; it is intentionally excluded from `pnpm dev`
- `pnpm dev:board:win` - Windows-friendly board dev command
- `pnpm build` - build all workspace packages/apps
- `pnpm lint` - lint all workspace packages/apps
- `pnpm format` - format repo files with Prettier
- `pnpm format:check` - check formatting
- `pnpm type-check` - type-check all packages/apps
- `pnpm type-check:graphql` - run the server GraphQL/Pothos type-check profile
- `pnpm test` - run tests across workspace
- `pnpm test:watch` - run tests in watch mode (parallel)
- `pnpm test:client` - run only client tests
- `pnpm test:server` - run only server tests
- `pnpm db:generate` - run prisma generate via turbo
- `pnpm db:migrate` - run prisma migrate via turbo
- `pnpm clean` - clean turbo outputs

## App-Level Commands

### Server (`apps/server`)

- `pnpm dev` / `pnpm start:dev` - run API in watch mode
- `pnpm dev:win` / `pnpm start:dev:win` - Windows-friendly API watch mode
- `pnpm build` - build `@repo/shared` for Node and compile the server to `dist/index.js`
- `pnpm start:dist` - run the built server from `dist/index.js`
- `pnpm test` / `pnpm test:watch`
- `pnpm type-check` / `pnpm type-check:graphql`
- `pnpm lint` / `pnpm lint:fix`
- `pnpm db:generate`
- `pnpm db:migrate`
- `pnpm db:migrate:deploy`
- `pnpm db:seed`

### Shared (`packages/shared`)

- `pnpm build` - compile runtime JS to `dist/` for Node consumers such as the built server
- `pnpm type-check`

### Client (`apps/client`)

- `pnpm dev`
- `pnpm dev:win`
- `pnpm build`
- `pnpm test` / `pnpm test:watch`
- `pnpm lint` / `pnpm lint:fix`
- `pnpm e2e`

### Board (`apps/board`)

Board URLs describe the complete display configuration. Parameters omitted from a
link use application defaults, including showing all categories in their natural
order; previously saved browser settings do not override the link. Changes made
in the settings panel are reflected in the URL.

Relay categories respect `Unordered` (alphabetical, without ranks, losses or
pinned leaders) and `UnorderedNoTimes` (also hides team and leg times). The public
event-detail API includes both `competitorsCount` and `teamsCount` per class so
the board can hide empty individual and relay categories.

- `pnpm dev`
- `pnpm dev:win`
- `pnpm build`
- `pnpm test:unit`
- `pnpm lint` / `pnpm lint:fix`
- `pnpm test:e2e`

## Database and Prisma

- Prisma schema: `apps/server/prisma/schema.prisma`
- Prisma Client output is generated into: `apps/server/src/generated/prisma`
- Pothos Prisma types are generated into:
  `apps/server/src/generated/pothos-prisma-types.ts`
- ORM: Prisma v7 with MariaDB adapter (`@prisma/adapter-mariadb`)
- `pnpm db:generate` runs Prisma generate for both the Prisma Client and the
  generated Pothos Prisma type map.
- Server `type-check` and `type-check:graphql` run `db:generate` first, so
  local clean checkouts regenerate ignored Prisma/Pothos generated files before
  TypeScript resolves them.

## Server GraphQL Architecture

The server GraphQL API is built with GraphQL Yoga, Pothos, and
`@pothos/plugin-prisma`.

- `apps/server/src/graphql/*` contains only global GraphQL infrastructure:
  Pothos builder setup, Yoga context helpers, root schema composition, scalar
  registrations, and HTTP/WebSocket integration.
- `apps/server/src/modules/*/*.graphql.ts` owns feature-level GraphQL type and
  field registration.
- Reusable GraphQL object/input/enum refs live in
  `apps/server/src/modules/*/*.graphql-types.ts`; root registration files should
  not be imported by another module just to reuse a type.
- `apps/server/src/modules/*/*.service.ts` owns business and data-access logic.
- `apps/server/src/modules/*/*.schema.ts` owns Zod input/output contracts when a
  module needs shared validation. Services should import `z.infer` types from
  these schemas instead of keeping parallel hand-written TypeScript input types.

## Docker Compose

This repository does not require root `.env` for application runtime.
Use app-level env files:

- `apps/server/.env`
- `apps/client/.env`
- `apps/board/.env`

Create them from examples:

```bash
cp apps/server/.env.example apps/server/.env
cp apps/client/.env.example apps/client/.env
cp apps/board/.env.example apps/board/.env
```

Start full app stack:

```bash
docker compose up -d --build
```

All app images use the repository root as their build context. Keep `patches/`
in that context: each dependency-install stage copies it before running pnpm,
because `pnpm-workspace.yaml` declares patched dependencies even for filtered installs.

Available compose overlays:

- `compose.mysql.yaml` - local MySQL/MariaDB-compatible DB
- `compose.minio.yaml` - local MinIO + init
- `compose.traefik.yaml` - Traefik labels/integration
- `compose.scaled.yaml` - static replicas for api/frontend
- `compose.infra.yaml` - attach shared external network
- `compose.remote.yaml` - host networking variant (API)

Docker Compose can also use a root `.env` only for Compose interpolation, for example:

- `SERVER_PORT=3001`
- `FRONTEND_PORT=3000`
- `BOARD_PORT=3002`
- `API_HOST=api.orienteerfeed.com`
- `FRONTEND_HOST=orienteerfeed.com`
- `BOARD_HOST=board.orienteerfeed.com`
- `TRAEFIK_CERT_RESOLVER=le`

An example Compose-only file is provided as [`.env.example`](./.env.example). Keep in mind that this root `.env` is optional and is meant for Docker/Traefik interpolation only, not for app runtime configuration.

## Helm / k3s Deployment

- Helm chart: `deploy/helm/ofeed`
- Deployment guide: `docs/DEPLOYMENT_K3S.md`

## CI/CD and Versioning Flow

### Automated versioning and GitHub releases

Releases are automated from `main` via `semantic-release`
(`.github/workflows/release.yaml`), but only when a release is explicitly
requested.

You can request a release in three ways:

- label a PR with one of `release:patch`, `release:minor`, `release:major`
- add `Release-Type: patch|minor|major` to the commit body when pushing directly
  to `main`
- use `workflow_dispatch` and select the desired release type manually

You can also use a commit marker like `[release:patch]`, but the
`Release-Type:` trailer is preferred because it keeps the subject line clean.

When a requested release reaches `main`, the workflow:

- calculates the next version from the requested release type
- creates git tag `vX.Y.Z`
- creates GitHub Release
- if needed, opens or updates a follow-up PR that syncs the root `package.json`
  version to the released tag

Because `main` is protected and changes must go through a pull request, the
workflow does not push generated release commits directly back to `main`.
Automated release notes live on the GitHub Release; keep `CHANGELOG.md`
maintained manually when you want a repository-local summary.

If no explicit release request is present, the workflow exits without creating a
new version.

Note:

- set optional secret `RELEASE_PLEASE_TOKEN` (PAT) to allow tag/release events to trigger downstream workflows (for example Docker publish). If it is not set, workflow falls back to `GITHUB_TOKEN`.

Example direct push with explicit patch release:

```bash
git commit -m "fix(auth): handle invalid refresh token" -m "Release-Type: patch"
git push origin main
```

### Docker image publishing

Docker images are published by `.github/workflows/publish-images-ghcr.yaml` only
for a release tag in the exact form `vX.Y.Z`. Each published image is a
multi-platform manifest for `linux/amd64` and `linux/arm64`, and has exactly
one release tag without the `v` prefix:

- `ghcr.io/orienteerfeed/ofeed/server:X.Y.Z`
- `ghcr.io/orienteerfeed/ofeed/ops:X.Y.Z` for `prisma migrate deploy`
- `ghcr.io/orienteerfeed/ofeed/client:X.Y.Z`
- `ghcr.io/orienteerfeed/ofeed/board:X.Y.Z`

The packages are public. Each image carries OCI source/version labels, an SBOM,
and a build provenance attestation. Set the package visibility to **Public** in
GitHub Packages after its first publication.

Client and board images are environment-neutral: public browser configuration
is generated as `/runtime-config.js` when the container starts. Set only the
documented `OFEED_*` variables in Docker Compose or Kubernetes; never expose
server secrets through those variables. Deployment guidance is in
[`docs/DEPLOYMENT_ARGOCD.md`](./docs/DEPLOYMENT_ARGOCD.md).

Existing Compose app-local `.env` files using `VITE_*` remain supported at
container startup. Non-empty `OFEED_*` values take precedence over their legacy
`VITE_*` equivalents. For naming, migration, and production verification, see
[`docs/FRONTEND_CONFIGURATION.md`](./docs/FRONTEND_CONFIGURATION.md).

The client and board images run as UID 101, which owns a pre-created
`runtime-config.js` so startup scripts can write it. The API image includes `wget`
for the Docker Compose `/healthz` check. When updating these Dockerfiles in a
source-based Compose deployment, rebuild the images with `docker compose build`
before running `docker compose up -d --remove-orphans`.

## Contributing

Please read [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution process and standards.

1. Create your feature branch: `git checkout -b feature/my-new-feature`
2. Commit your changes using Conventional Commits:

```bash
git commit -m "feat(server): add event image upload validation"
git commit -m "fix(auth): handle invalid refresh token"
git commit -m "docs(readme): update contributing examples"
git commit -m "feat(events): add competitor status sync" -m "Refs #45"
git commit -m "feat(events): add competitor status sync" -m "Closes #45"
```

3. Push to the branch: `git push origin feature/my-new-feature`
4. Submit a pull request :D


## Changelog

See [CHANGELOG.md](./CHANGELOG.md).

## Credits

- [Martin Křivda](https://github.com/martinkrivda)
- [Lukáš Kettner](https://github.com/lukaskett)
- [All Contributors](https://github.com/orienteerfeed/ofeed/graphs/contributors)

## License

[![License](https://img.shields.io/badge/license-GPLv3-blue.svg)](/LICENSE)

This repository is licensed under the GNU General Public License
v3.0. See [LICENSE](./LICENSE).

Contributions are accepted under the terms of [CLA.md](./CLA.md). By 
contributing, you agree that your contributions may be relicensed
and used in commercial products and SaaS offerings.

## Device-session authentication

User signin requires device metadata and returns a 15-minute access JWT. Native
REST clients rotate opaque refresh tokens; the web client renews through protected
HttpOnly cookies. Production requires a Vault-delivered ES256 signing-key file.
This changes the signin contract and invalidates legacy user tokens at cutover.
See the [integration contract](docs/entry-api-integration.md) and
[device-session operations](docs/ops/runbooks/device-sessions.md).

### Device telemetry

Event owners and admins configure devices/YAROC in Event settings → Devices & radios,
and use Insights → Device status for read-only monitoring. QuickEvent/oChecklist
self-register using the event password on a successful IOF upload, first heartbeat
or explicit registration request. Start monitoring (24 hours by default, maximum 72), and inspect 30-day telemetry.
See [the live device status contract](docs/specs/live-device-status.md).
Application admins can manage reusable YAROC/Meshtastic units in **Admin → System
devices** (`/admin/devices`), assign them to an event and start a separate system
collection. Event owners see these automatically assigned units read-only; their
history stays with the event when the physical unit is reassigned. See
[system radio devices](docs/specs/system-radio-devices.md).
For local notification fan-out run `docker compose -f compose.redis.yaml up -d`
and set the server-only `REDIS_URL`. MariaDB stores the durable status/history.
