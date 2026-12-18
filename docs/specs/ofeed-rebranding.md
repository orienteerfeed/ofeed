# OFeed rebranding and client redesign

- Status: in progress (brand direction selected, implementation not started)
- Scope: `apps/client` presentation layer only
- Issue: [#705](https://github.com/orienteerfeed/ofeed/issues/705)
- Design source: [`docs/design/ofeed.pen`](../design/ofeed.pen) (pages `As-is`,
  `Brand Exploration`)
- Plan: [2026-12-04 rebranding plan](../plans/2026-12-04-ofeed-rebranding.md)

## Goal

Give OFeed an original, recognizable sports identity and apply
it to every client screen without changing behavior: new symbol, wordmark,
OKLCH palette, typography, design tokens, PWA assets, landing page and a
redesigned results experience.

## Non-goals

- No changes to the backend, database, API contracts, GraphQL operations,
  business logic, result or split calculations, entries, payments,
  notifications, auth, feature flags, routing/deep links or PWA caching
  strategy.
- No parallel UI framework: shadcn/ui and Radix remain the technical base.

## Selected direction: Split

Chosen from three explored directions (Split, Overprint, Broadcast); scoring
and similarity risks are recorded on the `Brand Exploration` page.

- Symbol (revised 2026-12-18): the original OF monogram redrawn for Split.
  Two octagonal quarter bands (45° breaks) form the O, three bars form the
  F; sharp edges only, no curves or round caps, stroke 2.4 and gap 1.8 on a 24-unit grid, bars shortening by
  a constant step (9.6, 6.6, 3.6), every cut on the x = 12 / y = 12 axes. The
  outer arc is the accent. It replaces the earlier open ring with a detached
  segment. Works in mono, at 16 px and as a maskable icon.
- Palette (OKLCH): Ink `oklch(0.17 0.005 260)`, Paper `oklch(0.99 0 0)`,
  Stone `oklch(0.965 0.003 100)`, Graphite `oklch(0.48 0.01 260)`, Signal
  `oklch(0.93 0.19 115)`. Signal is reserved for the symbol's outer arc
  in dark contexts (darkened Signal `#7F8F00` on light backgrounds) and very
  small accents; it is never a large surface and
  never text on a light background. The interface stays neutral and quiet. Overprint magenta `oklch(0.50 0.20 340)` is kept
  as a data colour for course legs in split charts.
- Status colours are separate from brand colours and always paired with an
  icon and a text label: LIVE, UPCOMING, DONE, DRAFT, OFFLINE, RECONNECTING,
  success, warning, error, info.
- Typography: Archivo (variable, self-hosted, latin + latin-ext subsets),
  tabular numbers for all times, ranks and losses. Monospace is not used as a
  primary font.

## Product emphasis

The primary message is live synchronization of the whole event in one place,
not only results or splits: results, splits, online punches, late entries,
start-list changes, card changes, organizer announcements and event
management. The landing headline is "Sportovní akce v živém přenosu"
(`Pages.Home.Hero.Headline`); the claim "Každé ražení. Každá změna. Živě."
stays on the sign-in and registration panel. The headline keeps the existing
subtitle (`Pages.Home.Hero.Subtitle`). Data freshness and sync state are
always visible (synchronized, reconnecting, stale).

## Terminology

The product name in copy is "OFeed"; the long form "OrienteerFeed" is no
longer used in UI copy or brand material (domain and repository names stay
as they are). The primary domain is `ofeed.live`, `orienteerfeed.com` is
secondary; public links, QR codes and brand material use `ofeed.live`. Domains are
deployment configuration, not code:
[#708](https://github.com/orienteerfeed/ofeed/issues/708). "OFEED" in
capitals appears only in the logo wordmark (navigation bar, PWA icons, brand
assets), never in running text, titles or legal lines.

In Czech UI copy an event is "akce", not "závod" ("Akce", "Nejbližší akce",
"Detail akce", "Vytvořit akci", "Spravovat akci"). "Závodník" (competitor)
is unchanged. The cs locale strings are updated accordingly; other languages
already use the neutral "event" equivalent.

## Designed here, delivered separately

These are part of the visual design in `docs/design/ofeed.pen` but need API
changes, so they are out of scope for this change:

- Live timeline in `Výsledky` → `Živě`:
  [#706](https://github.com/orienteerfeed/ofeed/issues/706).
- Spectator reactions on result rows (long-press picker, row summary, emoji
  flight animation): [#707](https://github.com/orienteerfeed/ofeed/issues/707).
  Emoji images in `docs/design/assets/reactions/` are rendered from Noto
  Color Emoji (open licence).

## Acceptance criteria

- AC-01: all colours come from semantic CSS custom properties defined in
  `src/index.css` with `@theme inline`; light and dark are designed
  separately; `system` theme remains the default and selectable.
- AC-02: text contrast is at least 4.5:1 (3:1 for large text) and non-text UI
  contrast at least 3:1 in both themes; verified by calculation and by
  automated checks, with manual review recorded separately.
- AC-03: random event placeholders and `Math.random()` visual fallbacks are
  removed; events without a `featuredImage`, or whose image fails to load,
  render a generated cover: contour lines derived from the event id
  (FNV-1a hash seeding mulberry32; centre, stretch, rotation, harmonics and
  line spacing), every fifth line emphasised as an index contour. The same
  event always gets the same cover; colours come from theme tokens
  (`--surface` background, `--muted` lines) so light and dark both work. It
  is an inline SVG, not a network image, and is `aria-hidden`. Reference
  generator: `docs/design/tools/cover-placeholder.mjs`.
- AC-04: event discovery keeps the card, table and map views (map behind
  `ENABLE_MAP_VIEW`); map markers and popups follow the brand.
- AC-04e: the map view is full-bleed: the map fills the page behind the
  header, filters and event list; the list sits on the page background and
  the map fades in from it (horizontal gradient from `--background`) and
  under the toolbar (vertical gradient). Base map is desaturated: pale grey
  with white streets in light theme, near-black with muted streets in dark
  theme. Markers are round dots with a contrasting ring; the selected event
  is a larger ring marker with its name; LIVE events use the live colour;
  clusters show a count; the user's location is a blue dot with a halo.
  A "search this area" action sits at the bottom of the map.
- AC-04a: the landing page prioritises LIVE events, then upcoming events and
  recent results; the HeroScene illustration is removed as the hero backdrop;
  existing list, card and map views, filtering, pagination and the
  `ENABLE_MAP_VIEW` flag keep working. When nothing is LIVE and no next event
  is known, the LIVE panel shows a "quiet forest" headline. From the `lg`
  breakpoint the panel background is the original arena drawing, re-composed
  around the text (parts keep their proportions, no overlap with the text)
  without changing the panel size, as a decorative loop (`aria-hidden`, theme
  colours, lazily loaded): all race phases (entries, start, radio controls,
  finish, IT centre, results) stay visible without highlighting or captions,
  radio controls broadcast, a course overprint joins start, controls and finish over faint
  contours, and differently coloured GPS-tracked runners start at an interval
  in a loop, wander between controls but pass through each one, and pop a
  split bubble (loss/gain) at every control and the finish. The scene is
  static under `prefers-reduced-motion`. Empty event lists show a simple swaying control flag.
- AC-04b: the event detail header shows the date and start time, then a
  "QR" badge; it carries no event status badge (the status is on the Info
  tab). The badge opens a popover (desktop) or bottom sheet (mobile) with a QR
  code of the public event URL with the light symbol in its centre (error
  correction level H, modules behind the symbol cleared, also in the PNG
  download), the URL, "copy link" and "download PNG" actions. When
  `externalSource === 'ORIS'` and `externalEventId` is set, an ORIS badge
  next to it links to `buildExternalEventUrl('ORIS', externalEventId)` in a
  new tab (`rel="noopener noreferrer"`). In dark mode the ORIS logo uses the white
  negative variant (`oris-logo-negative.svg`), not the orange one. This badge
  is the only ORIS link on the event page; the Info tab class section links
  Eventor events and official results only.
- AC-04f: event cards show the start time after the month and weekday
  ("LISTOPAD · NE · 10:15"); list and map rows show it under the date block.
  Events without a start time show no placeholder.
- AC-04c: event detail actions and tabs match the current app; the redesign
  adds none. The live timeline is not a new tab: it extends the existing
  `Výsledky` → `Kategorie | Klub | Živě | Oblíbení` mode (`LiveResultsView`;
  Oblíbení per [competitor favorites](competitor-favorites.md)) and is
  delivered in [#706](https://github.com/orienteerfeed/ofeed/issues/706)
  because it needs API changes; the rebrand only restyles the current mode
  switch and live results. Tabs: Info, Výsledky, Mezičasy. Actions: sound and notification
  toggles, Board (when a board URL exists) and, for the event owner,
  Report, Přehledy, Přihlášky, Nastavení. Mobile keeps the single overflow
  menu. Both reuse existing data and
  `qrcode.react`; no API change.
- AC-04d: the About page (`/about`) is redesigned: intro, key facts,
  capabilities, an authors section (Martin Křivda, Lukáš Kettner; initials
  avatars, role, short bio, GitHub link), other contributors and Weblate
  translators, open source (GPL v3, GitHub, Discord, support) and help links.
  All copy is translated (the page is hardcoded English today). Roles, bios
  and GitHub handles are confirmed by the authors before release.
- AC-04f: sign-in, registration, Moje akce, profile, notifications and the
  404/403 pages follow the redesign with unchanged fields, actions and
  routes. The 404 and 403 pages get translated copy (hardcoded English today)
  and keep both actions (back, home). The 403 page has two
  orienteering-themed variants chosen by context, not at random: "Prostor
  závodu" (embargoed area, control flag) for event organizer pages guarded by
  `requireEventAccessOrForbidden`, and "Zakázaný prostor" (out-of-bounds
  area, ISOM purple vertical stripes) for application administration and any
  other 403. The guard passes the area on `ForbiddenError`; no API change. Sign-in and registration show the
  existing SSO buttons (`SsoButtons`, providers from `ssoProviders`; today
  Google and ORIS) above the e-mail form, separated by a "nebo e-mailem"
  divider, with provider logos on both pages (registration uses
  `Sso.ContinueWith`); the ORIS logo uses the white negative variant in dark
  mode. The block is hidden when no provider is enabled, as today.
- AC-05a: the category results table keeps today's primary view on every
  width: all radio controls and the finish side by side, no switching
  between finish and individual controls. Column headers show only the
  control code (`31`, `57`, `100`), never `R1`-style labels, here and in
  live feed texts. Radio cells show time, rank in parentheses and loss; the
  fastest time at a control is emphasised; a running competitor shows the
  running time at the next control. On mobile the finish time and loss share
  one column (as the existing single-radio layout does); with more controls
  than fit, the table scrolls horizontally with rank and name pinned. The
  `Kategorie | Klub | Živě` view switch stays.
- AC-05: results tables keep focus, scroll position and layout stability
  during live updates; print output still works. For a category configured
  without times, the print report shows status instead of start, finish, and
  loss times.
- AC-05b: the registration deadline badge updates automatically at its phase
  boundaries without continuously re-rendering the home or event detail page.
- AC-06: new PWA icons (any + maskable, 192/512, apple-touch, favicon SVG/ICO)
  and theme colours; PWA id, scope, service worker and offline behaviour are
  unchanged; the hardcoded white standalone background is removed.
- AC-07: all new user-facing strings exist in en, cs, de, fr, es and sv.
- AC-08: brand guidelines are published in `docs/brand/`.

## Edge cases

- No, one or many LIVE events on the landing page.
- Very long event names and translations (de, fr) at 320 px width.
- Broken or slow `featuredImage` URLs.
- Offline or reconnecting live data: stale data must be visually distinct.
- `prefers-reduced-motion` and 200 % text zoom.

## Test plan

- `pnpm --filter ./apps/client lint`, `type-check`, `test`, `build`, `e2e`.
- Update e2e specs that assert palette class names
  (`e2e/split-duel.spec.ts`, `e2e/results-mobile.spec.ts`) to assert semantic
  state instead.
- Before/after screenshots at 320, 375, 390, 430, 768, 1024, 1280, 1440 and
  1920 px in both themes.
- Automated accessibility checks plus a recorded manual keyboard and screen
  reader pass.

## Open items

- Trademark search for the symbol and wordmark has not been done.
- ADR for self-hosted fonts and the semantic token layer.
