# Spectator reactions (#707)

- Branch: `feature/707-spectator-reactions`
- Spec: [spectator-reactions](../specs/spectator-reactions.md), ADR 0035

## Steps

| Step | Status |
| --- | --- |
| Spec, ADR, data-protection, changelog | done |
| Shared contracts (`packages/shared/src/reactions.ts`) | done |
| Prisma schema and migration | done (SQL matches `prisma migrate diff`; all 96 migrations applied with `prisma migrate deploy` to a clean scratch database, no schema drift afterwards) |
| Server module (service, policy, limiter, batcher, cleanup, GraphQL) | done |
| Client (picker, summary, flights, hooks, provider, settings card, i18n) | done |
| Server and client tests, lint, type-check, GraphQL type-check | done |
| Browser check at 320 px, two sessions | done in headless Chromium with touch emulation (20 checks: long press, slide to choose, other session sees the count in about 0.6 s with a flight, toggle off, reduced motion, keyboard menu, youth positive-only, organizer settings, require sign-in, closed window read-only) |
| UI refinement after review (inline summary after the name, hover-intent picker, no row growth, settings card in a column) | done; browser-checked on desktop and at 320 px against a reactions-off height baseline |
| Real iOS/Android long-press check | todo (emulated touch cannot prove native scroll blocking or the iOS callout behaviour) |
| Open PR into `develop` | todo |

## Open questions

- No in-app privacy notice page exists; list `ofeed-reaction-viewer` there later.
- Multi-day events: window counts from `Event.date` (no end date column).

## Next action

The browser check found and fixed two defects: keyboard focus did not move into the picker (it was focused while still hidden), and the summary's 16 px images made rows with reactions about 1.3 px taller than rows without. Next action: check long-press on a real iOS and Android device, then open review.

Delete or archive this plan when the PR is merged.
