# Spectator reactions (#707)

- Branch: `feature/707-spectator-reactions`
- Spec: [spectator-reactions](../specs/spectator-reactions.md), ADR 0035

## Steps

| Step | Status |
| --- | --- |
| Spec, ADR, data-protection, changelog | done |
| Shared contracts (`packages/shared/src/reactions.ts`) | done |
| Prisma schema and migration | done (SQL matches `prisma migrate diff` against the `develop` schema; not applied to a database, see next action) |
| Server module (service, policy, limiter, batcher, cleanup, GraphQL) | done |
| Client (picker, summary, flights, hooks, provider, settings card, i18n) | done |
| Server and client tests, lint, type-check, GraphQL type-check | done |
| Browser check at 320 px, two sessions | todo |
| Real iOS/Android long-press check | todo |
| Open PR into `develop` | todo |

## Open questions

- No in-app privacy notice page exists; list `ofeed-reaction-viewer` there later.
- Multi-day events: window counts from `Event.date` (no end date column).

## Next action

The local `ofeed` DB has drift (migration `20261219120000_mcp_connectors` from another branch) and two unapplied `develop` migrations, so `prisma migrate dev` would want a reset. Apply on a clean DB (`prisma migrate deploy`), then run the browser check.

Delete or archive this plan when the PR is merged.
