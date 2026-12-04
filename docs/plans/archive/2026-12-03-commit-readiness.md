# Commit readiness — 2026-12-03

## Scope

Review the existing working tree on `develop`: split duel, profile ORIS
registrations ([#694](https://github.com/orienteerfeed/ofeed/issues/694)),
mobile favorites ([#293](https://github.com/orienteerfeed/ofeed/issues/293))
and external sign-in presentation.
Specs: `../../specs/split-duel.md`, `../../specs/profile-registrations.md`,
`../../specs/competitor-favorites.md`, `../../specs/external-sign-in.md`.

## Status

- [x] Read workspace rules and inspect the existing changes.
- [x] Focused server tests: 33 passed.
- [x] Complete code review: no blocking functional defect identified.
- [x] Client suite: 65 files, 488 tests passed with `--maxWorkers=1`.
- [x] Client/server types and strict GraphQL types; Prisma generation passed.
- [x] ESLint on changed client/server files; Prettier on changed supported files;
      `git diff --check` passed.
- [x] Chromium split duel and favorites: 10 desktop/mobile scenarios passed.
- [x] Client production build passed, including PWA generation.
- [x] Link the missing feature issue and include sign-in changes in the changelog.
- [x] Mobile results/background-refresh Chromium regressions: 35 passed.
- [x] Prepare explicit commit scope and message. Git staging remains a human
      action: managed execution policy rejected `git add` with
      "mutating git commands are performed by the human operator".

## Validation notes

- Used Node.js 24.15.0 and pnpm 11.4.0.
- The first parallel client run was interrupted by a runtime restart. A second
  run reported five failures under contention; the four affected files passed
  all 56 tests independently, and the final full single-worker run passed.
- Chromium was missing, so its headless binary was downloaded into
  `/private/tmp/ofeed-review-browsers`. Browser execution required leaving the
  sandbox because macOS denied Chromium's Mach port registration inside it.
- Browser checks use deterministic transport fixtures rather than live ORIS
  or a production backend. Firefox/WebKit and live-provider acceptance were
  not run. No persistence or environment changes are included.
- Existing device/bank plan acceptance items remain outside this change scope.

## Proposed commit

`feat(results): add split duels and verified ORIS profiles`

Include mobile favorites actions/dialog, provider sign-in presentation,
six-language resources, additive GraphQL queries, registration refresh,
regression tests and specifications. Refs #694, #293.

No commit, push, merge, deployment or release is part of this preparation.
