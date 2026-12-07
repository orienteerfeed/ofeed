# 2026-12-04 OFeed rebranding

- Branch: `feature/ofeed-rebranding` (from `develop`; the requested `feat/`
  prefix is not an approved branch prefix in this repository)
- Issue: [#705](https://github.com/orienteerfeed/ofeed/issues/705)
- Spec: [ofeed-rebranding](../specs/ofeed-rebranding.md)
- Design: `docs/design/ofeed.pen`

## Status

| #   | Step                                       | Status  |
| --- | ------------------------------------------ | ------- |
| 1   | Audit of `apps/client`                     | done    |
| 2–4 | Brand exploration, 3 directions, selection | done    |
| 5   | Visual design in pen.dev (key screens)     | done, awaiting review |
| 5b  | Logo and graphic system (final SVG)        | pending |
| 6–7 | Design system and tokens                   | pending |
| 8   | shadcn/ui component restyle                | pending |
| 9   | Global navigation (header, bottom nav)     | pending |
| 10  | Landing page                               | pending |
| 11  | Event discovery                            | pending |
| 12  | Event detail                               | pending |
| 13  | Results and splits                         | pending |
| 14  | Remaining screens                          | pending |
| 15  | PWA assets                                 | pending |
| 16  | Responsive and accessibility audit         | pending |
| 17  | Tests and regressions                      | pending |
| 18  | Brand guidelines and docs                  | pending |

## Audit findings that shape the work

- Tokens live only in `apps/client/src/index.css` (stock shadcn neutral).
  `tailwind.config.js` is a dead v3 config; `components.json` still points to
  it.
- Inter is declared but never loaded; `font-mono` is used 74 times.
- 472 named palette classes (`bg-green-500` etc.) in 50 files; worst:
  `Alert.tsx`, `EventResultsView.tsx`, `SplitTable.tsx`, `DangerZoneCard.tsx`.
  About 58 hex literals, mostly in print popups.
- `EventCard.tsx` picks a random placeholder with `Math.random()` on every
  render; no image error fallback exists for event images.
- `HeroScene` in `HomePage.tsx` fakes dark mode with `invert`; the
  `animate-fade-in` class is undefined.
- Header uses a right-side sheet on mobile; there is no bottom navigation.
- Two manifests disagree (`vite.config.ts` and `public/manifest.json`); no
  maskable icon, no 192 icon in the generated manifest, shortcuts point to
  non-existent routes; standalone CSS forces a white background; there is no
  install/update UI.
- `ThemeToggleButton` cannot return to `system`.
- Locales are out of sync (de and fr miss whole sections).
- e2e specs `split-duel` and `results-mobile` assert palette class names.
- `src/routes/__root.tsx` error fallback is hardcoded Czech; `AboutPage`,
  `NotFoundPage` and `NotAuthorizedPage` are hardcoded English.
- `EventDetailTabs.tsx` hardcodes English mobile tab labels (`Info`,
  `Results`, `Splits`) instead of i18n keys.
- Recharts 3 charts ignore `--chart-*` tokens (`SplitChart.tsx` hex palette).

## Decisions

- Direction "Split" selected (score 37/40 vs 32 and 29), symbol refined to
  avoid resemblance to the power icon. Remaining risk: it can read as a
  progress ring; trademark search not done.
- Signal yellow is a surface/dark accent only; status colours are separate.

## Open questions

- Should PWA `manifest.json` in `public/` be removed in favour of the
  generated manifest? It changes the PWA `id` source, so it must keep
  `id: "/?utm_source=pwa"` to preserve existing installs.

## Design state

- `Split · Design System`: themed tokens (`s-*`, light/dark), components
  (symbol, lockup, buttons, status badge, chips, input, search, result row,
  event row, top bar, bottom nav, desktop header) and the brand identity board
  (lockups, clear space, minimum sizes, PWA icons, misuse).
- `Split · Screens`: mobile landing, live results, splits and event discovery;
  desktop landing and event results; light and dark.
- Added: live sync status and live feed (online punches, late entries,
  start-list and card changes, announcements), event live feed tab, organizer
  event management overview, events page in card, table and map views.
- Event detail actions and tabs reduced to what the app has today
  (no Dokumenty, Startovní listina or extra tabs); mobile uses the overflow
  menu. The design-only "Živě" feed tab stays on the live feed screens.
- Event cover placeholder: deterministic contour lines from the event id
  (generator in `docs/design/tools/`); hero claim changed to "Každé ražení.
  Každá změna. Živě.".
- About page (desktop, mobile) with authors section; author roles, bios
  and GitHub handles are placeholders awaiting confirmation.
- Added: QR badge (popover on desktop, bottom sheet on mobile) and ORIS badge
  in the event header; Czech copy uses "akce" instead of "závod" on the
  Split pages (Brand Exploration left as a historical record).
- Map view: full-bleed map with a fading edge (Catch-like), light and dark
  screens. Feasibility (react-mapy 0.2.1, maintained by the project author):
  `LeafletMap` already takes a `theme` with `tileFilter`/`tileOpacity` and
  custom objects extending a preset, so the grey and dark looks need no
  library change (client passes a custom theme; Mapy.com has no grey mapset,
  only basic/outdoor/winter/aerial/names-overlay, so `basic` plus a filter).
  Proposed react-mapy addition: `tileMask` theme property (CSS `mask-image`
  on `.leaflet-tile-pane` only) for the edge fade, so markers stay sharp and
  no overlay blocks pointer events. Client side: `fitBounds`
  `paddingTopLeft` equal to the list width so markers never sit under the
  list. Mapy.com attribution and logo stay visible.
- Account and utility screens: sign-in (desktop light/dark with a contour
  brand panel, mobile), registration (mobile), Moje akce (desktop table,
  mobile list with status and visibility), profile (desktop side navigation,
  mobile tab chips; personal info and SI cards), notifications (mobile,
  unread state, pagination), 404 (desktop, mobile) and 403 (mobile dark).
  Error pages use an orienteering control flag on a contour disc; their copy
  is hardcoded English today and needs i18n keys.
- About page: no navigation item is active (About is not a main section).
- Date and time pickers: frame `Date and Time Pickers` on the Design System page
  (calendar with app dropdowns, localized labels, hour/minute lists inside the
  same popover). Entries status: frame `Entries Status` with the orange
  `s-closing` token (open, closing within 3 h, closed; light and dark).
- Not yet designed: checkout, organizer settings, report, insights, admin.

## Implementation phases (started 2026-12-04)

Goal set by the user: implement the whole redesign from `docs/design/ofeed.pen`
in `apps/client` (Atomic Design, shadcn/ui, Tailwind CSS v4, TypeScript), with
at least 80 % unit test line coverage of `src/` and Playwright coverage of at
least 80 % of the designed screens.

| Phase | Scope | Status |
| --- | --- | --- |
| A | Tokens (`index.css`), Archivo, brand symbol/logo atoms, status colours | done |
| B | App shell: desktop header, mobile top bar, bottom nav, footer | done |
| C1 | Landing, event discovery (cards, table, map), cover placeholder | done |
| C2 | Event detail header, QR/ORIS badges, actions, tabs | done |
| C3 | Results and splits restyle (AC-05a), live mode | done |
| C4 | About, auth (SSO), My events, profile, notifications, 404/403 | done |
| C5 | Organizer (settings, entries, report, insights), admin, checkout | done |
| D | PWA assets and manifest | done |
| E | Unit tests to 80 % lines, Playwright screen specs, e2e palette fixes | in progress (admin e2e pending) |
| F | Docs: `docs/brand/`, CHANGELOG, README | pending |

## Checks run (2026-12-05)

- `tsc --noEmit` and ESLint on `src` and `tests`: clean.
- Vitest: 1328 passed, 3 skipped (the skipped tests wait for the bugfix in
  PR #711). Full-`src` coverage (`coverage.include = src/**`, generated files
  excluded): lines 89.7 %, statements 88.4 %, branches 79.6 %,
  functions 88.3 %.
- Playwright (Chromium, mocked API): about 150 tests pass.
  `sessions.spec.ts` needs a real backend and is excluded. Firefox and WebKit
  not run yet.

## Open follow-ups

- Admin sub-routes (users, events, registrations, system messages, devices,
  ranking) have no e2e spec yet (in progress).
- Add `coverage.include` for `src/**` to `vitest.config.ts` so the reported
  number is the real one.
- Un-skip the 3 tests after PR #711 lands in `develop`.
- About page author roles and bios are placeholders.
- Stray floating button at the right edge: traced to the React Query Devtools
  toggle (`AppProviders.tsx`); it is not rendered in production builds. Open
  decision: leave it or gate it behind an env flag.
- Feedback feature (Roadmap, report a bug, contact form) is designed in
  `ofeed.pen` but not specified; decision: Discord webhook (URL in Vault),
  reporter's e-mail included, replies sent manually by e-mail, no database.

## Next action

Merge the admin e2e spec, run Firefox and WebKit, update CHANGELOG and README,
open a draft PR for #705.
