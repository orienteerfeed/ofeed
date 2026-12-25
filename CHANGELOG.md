# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- List radio punches, including unmatched cards, under event Insights.
- Forward matched radio punches to MeOS through the MIP poll (`<p>` elements).
- Forward start time and note changes, and start check-ins (as check punches),
  to MeOS through the MIP poll.
- Import course definitions, controls, maps and category assignments in one
  request. Synchronization archives unused courses without changing their IDs.
- Add a public roadmap built from GitHub milestones and an in-app report form
  (bug, feature request, contact) with attachments, a screenshot editor and
  opt-in technical data. Reports are protected by Cloudflare Turnstile and sent
  to a Discord channel through a webhook; replies are sent by e-mail. Refs #713.

### Changed

- Send MeOS only the changed fields of competitors it already knows, so the MIP
  poll does not write older values back over newer MeOS data.
- Keep a start check-in when a MeOS upload reports an unknown status.
- Clear a DNS in MeOS when the start changes it to OK or late start, or unchecks
  it. Fixes #723.
- Fix MIP status codes for did not finish, over time, not competing and
  cancelled, which MeOS read as unknown.
- Show favorite competitors as an Oblíbení results mode next to Kategorie,
  Klub and Živě, in a results-style table, instead of a dialog opened from the
  event header. The mode appears only with a selection; notification links
  and `view=favorites` / `tab=favorites` URLs open it.
- Show the start time on event cards and in list and map rows.
- Remove the event status badge from the event detail header and the ORIS
  button from the Info tab class section; the header ORIS badge stays.
- Bring back the original OF monogram as the OFeed symbol, redrawn with
  sharp edges (octagonal O, square cuts) on a 24-unit grid and an accent outer
  arc (Signal in dark
  contexts, darkened Signal `#7F8F00` in light ones). Regenerate every export:
  client and board favicons (SVG, ICO), PWA, maskable and Apple touch icons,
  the e-mail and QR code logo, brand assets and the settlement PDF header. The event share QR code shows
  the symbol in its centre.
- Restyle the split table like the results table (flat rows, plain
  right-aligned times, text-colour highlights, quieter sorting), fill the
  container width when a class has few controls, and add rank and the
  cumulative finish time to the finish leg. Split tooltips share one layout
  with the loss to the fastest or leader (or the lead over the next) and the
  loss or lead against your favourites who ran the same controls.
- Keep every phase of the home page arena scene visible instead of
  highlighting them in turn, drop the rotating phase captions and make the GPS
  runners, course, radio waves and split bubbles more pronounced.
- Redesign the whole client with the "Split" visual identity: design tokens and
  Archivo font, new app shell with bottom navigation, landing page, event
  discovery, event detail, results and splits, account, organizer and admin
  screens. Rename the product to OFeed in all copy. Associate form labels with
  their inputs and localize sidebar and table labels. Replace the browser's
  native date, time, date-time and month inputs with app-styled pickers, and
  flag entries closing within three hours in orange. Give empty event states
  context-specific copy, a swaying control flag and, in the LIVE
  panel, the original arena drawing as an animated background. Print
  category results as a dedicated report with a QR code to the class, and
  restyle the entry settlement PDF in the OFeed design. Refs #705.
- Move the OFeed IOF XML extension namespace to
  `https://ofeed.live/xml/extensions/1` while keeping the previous URI
  readable during the transition.

- Publish stable releases after green main CI and RCs on demand from develop.
  Publish matching GHCR images, protect release tags, and roll stable release
  notes into the changelog through a pull request.

- Show provider logos and localized sign-in labels on the sign-in page.

- Sign new accounts in automatically after registration in the web client,
  using the regular sign-in and device session; fall back to the sign-in page
  with an "account created" notice when that fails. Refs #718.

- Open competitor favorites from the event actions after the first selection.
  Tap a competitor's name on mobile to manage favorites without widening the
  results table. Refs #293.

### Fixed

- Keep the MeOS device online while MeOS only polls MIP.
- Show a readable punch in the changes report instead of raw JSON.
- Stop logging the same organisation, short name and registration change on
  every IOF XML upload. Clubs whose names differ only by diacritics or case
  (for example Kotlarka and Kotlářka) are no longer merged into one
  organisation, and a registration without a CZE id no longer flips with the
  order of person ids between start and result lists.
- Run the local development database on MariaDB 11.4 (LTS) in a named Docker
  volume instead of `mysql:latest` with a host bind mount, which failed
  migrations on current MySQL (`MD5()` missing) and on case-insensitive macOS
  and Windows file systems. Existing `./mysql-data` contents are not migrated.
  CI now applies all migrations and checks schema drift on MariaDB 11.4 and
  `mariadb:latest`.

- Log GraphQL and network errors again with Apollo Client 4, keep the shared
  notification defaults unchanged when settings are toggled, and make
  `useFormField` report use outside a form field. Fixes #710.

- Apply a changed instance name sent by QuickEvent/OChecklist on registration
  or heartbeat instead of keeping the name from the first registration.

- Upgrade optional YAROC reception to 0.1.4 with a working main package loader,
  macOS ARM64 binaries and corrected MQTT timezone offsets. Keep DST-crossing
  sessions blocked until IANA-aware decoding is supported upstream. Refs #435.

- Simplify radio device settings with duration/interval presets, pasted MAC and
  node ID support, automatic names and advanced connection options. Keep
  monitoring and reception duration edits separate. Refs #435.

- Validate YAROC receiver actions against current configuration, registered
  radios and server availability; disable unavailable actions and prevent
  duplicate requests.

- Confirm zero-total entry orders as paid for every payment method without QR,
  cash or online payment requests in checkout, entry detail and email.

- Automatically select card rental for an empty entry card number and deselect
  it for a filled number, only when the event offers card rental.

- Remove license selection from public entries and resolve the competitor's
  license server-side from the matching cached federation registration.

### Added

- Document REST acknowledgement of event changelog entries for integrations in
  `/reference`, sharing the same processing logic as GraphQL. Refs #370.

- Publish GitHub release candidates from `develop` on demand after green CI. RC
  tags are separate from stable tags and leave automatic dev deployments
  unchanged.

- Show read-only ORIS registrations and a verified identity badge in the user
  profile. Automatically refresh current-season registrations. Refs #694.

- Switch between all split results and a duel with side-by-side leg times,
  cumulative times, ranks and text highlighting for the largest relative losses.
  The duel opens with a runner picker and preselects an unambiguous match from
  the signed-in user's linked ORIS account. Refs #694.

- Enable autonomous Codex Git/GitHub development and network access, including
  feature commits, pushes, PR creation and worktrees, with approval boundaries
  for destructive operations and PR merging.

- Organizer lookup and verification through ARES, country-directory selection
  and simplified settlement settings. Saving complete organizer details
  automatically enables settlement PDFs without a separate checkbox. Organizer
  name/autocomplete comes first, followed by IČO. Country selection uses the
  shared form select with consistent localized country names in event parameters
  and billing details.

- Configure event organizer company and payer billing details; download current
  settlement PDFs for processed entries and attach them to processing
  confirmation emails.

- Admin-managed system radio inventory with reusable event assignments,
  independent system reception, preserved event history and read-only owner
  visibility. Refs #435.

- Profile management of registration-based competitor follows across events,
  including pause/resume, cancellation and migration of existing saved
  selections. Refs #293.

- Event-scoped competitor favorites with stars, a Favorites tab, account or
  local browser persistence, and inbox updates for observed
  start/radio/finish/readout and result corrections. Refs #293.

- Persistent user notification inbox for new entry orders and received payments,
  with live updates, read state, paginated history and 90-day retention. Refs
  #293.

- Automatic generic IOF and authenticated MeOS MOP source monitoring, including
  import state, received payload size and processing duration. Device settings
  register only radio units; the device insight uses shared navigation and UI
  components.

- Event settings for devices and persistent YAROC configuration; QuickEvent and
  oChecklist self-register through event-password authentication on successful
  uploads, heartbeats or an explicit registration endpoint. Existing upload and
  bearer-heartbeat contracts remain supported.

- Private device status insight with scoped heartbeat tokens, 30-day telemetry
  history, outage intervals and optional YAROC 0.1.3 radio reception.

- Weekly and manually triggered GHCR cleanup retains the five newest images per
  application package and removes older images and unused manifests.

- Event class settings can permanently delete a category and its dependent
  competition data after confirmation, preserving shared entities and payments.

- Expand the entry timeline report with order/payment summaries, race-day
  detail, payment methods, category counts and paginated entry rows, with full
  CSV/print exports limited to race day or today.

- Event promo codes with percentage discounts, revocation, checkout price
  previews and immutable applied-code records; registration discounts can opt
  into combining.

- Configure registration-based discounts (for example `ABC*`) on entry fees and
  card rental, including free entry, with server pricing and cart estimates.

- ORIS SSO server-side identity verification (`ssoUser` call from the API
  callback). The provider is enabled when `ORIS_SSO_ENABLED` is on and both
  `ORIS_SSO_CLIENT_ID` and `ORIS_SSO_CLIENT_SECRET` are set.

- Groundwork for external sign-in (ORIS SSO now, Google/GitHub later):
  `UserIdentity` model, `/rest/v1/auth/sso` start/callback/link routes, sign-in
  and sign-up buttons and a profile "Linked accounts" card shown only for
  providers with implemented identity exchange and configured credentials. ORIS
  remains unavailable while its token verification call is pending its contract.
- Entries-over-time insight: cumulative and daily competitor entries from the
  opening to the race, with deadline markers, late entries and a class filter.
- Radio (online split) controls: organisers mark them in Settings › Files.
  Results show a column per radio control and place runners on course
  provisionally by their last radio split.
- Bank payment import: organizers register their Fio account, the desktop
  collector reports incoming payments, and exact matches record bank-import
  receipts that mark entry orders paid; unmatched payments can be resolved
  manually.

- Push notifications of matched, overpaid and unmatched bank payments to the
  organizer's registered phones, switchable per status.

- Optional event payment lifetime with automatic cancellation of unpaid received
  non-cash orders and deadline notices on checkout and entry detail.

- Event anomaly analysis for fast first splits, off-grid starts and observed
  start-unit punches, with coverage, filtering, CSV export and printing (issue
  #164).

- Event timing-card insight for missing and duplicate chips across categories,
  with filtering, complete duplicate groups, CSV export and printing.

- Event-wide numeric payment-reference prefixes in service payment settings,
  used for new entry orders and QR payments within the 10-digit variable-symbol
  limit.

- Device sessions with 15-minute ES256 access JWTs, Vault-managed signing keys,
  rotating refresh tokens (30 days sliding, 90 days absolute), replay detection,
  browser automatic renewal and device revocation in profile settings.

- Transactional 24-hour `Idempotency-Key` replay for REST entry and competitor
  creates and competitor status changes, preventing duplicate offline retries.

- Event Insights catalog with received-payment filtering, currency totals, CSV
  export and printing for event owners and administrators.

- Auditable CASH/QR entry payment receipts with retry-safe recording, operator
  and device attribution, and event/desk closing-report endpoints.
- Event-scoped SRR/SI readout punch ingestion with durable retry identities,
  cross-device deduplication, delayed card matching and live result updates.

- Indexed documentation for product, architecture, ADRs, specs, API sources,
  development, operations and security, with one shared agent entry point.
- Continuous deployment of successful `develop` builds to `dev.ofeed.live` and
  `api.dev.ofeed.live`, with image digests, versioned charts and GitOps updates.
- Optional dedicated API ingress, digest-required image rendering and migration
  sync ordering for environments whose runtime secrets are managed by ESO.
- Release-only GHCR publishing for immutable multi-architecture client, server,
  board, and database-migration images.
- Runtime frontend configuration, Argo CD PreSync migrations, and optional
  Kubernetes Secret or Vault Agent secret delivery.

### Changed

- CI validation uses Node.js 24 actions and an explicit Ubuntu 24.04 runner to
  avoid deprecated action runtimes and automatic operating-system migration.

- Board: not-competing (MS/NC) athletes stay in the start list marked after the
  name (`(MS)` in Czech, `(NC)` otherwise, or a unicorn with emojis on). Once
  they have a time they move below running athletes and before DNS, sorted by
  time in default mode or alphabetically in unordered modes, without a rank or
  loss. Completed MS/NC remain visible with the start list hidden; the no-times
  result mode hides their times.

- Active runners show their elapsed clock at the next unpassed online control,
  moving to the finish column after the last recorded radio split.

- Mobile category results with one online control stack finish time and loss to
  fit the full table without horizontal scrolling.

- Mobile split analysis uses narrower pinned names, optional clubs, tap-to-open
  competitor details and compact sorting controls.

- Mark the exact race start date/time on the cumulative entry chart and plot
  actual receipt times so same-day entries after the start remain visible.

- Entries-over-time cumulative chart uses a smooth curve and a class-filtered
  linear trend.

- Show Czech domestic bank account numbers alongside IBAN in entry payment
  details, printouts and payment notification emails.

- Use one shared upload zone above event file status sections for start lists,
  courses and results, with a taller themed surface and centered File upload
  action.

- Default `ORIS_API_BASE_URL` is now `https://oris.ceskyorientak.cz/API/`.
- Compact public entry category cards into a two-column mobile grid and show
  remaining places, with occupancy and birth-year details in a tooltip.

- Home-grid event cards with open entries now offer a localized entry action
  that opens the event detail and scrolls directly to the entries section.

- **Breaking:** signin requires `deviceId` and `deviceName`, and returns
  `accessToken`/`expiresIn` instead of `token`. Legacy user JWTs require a fresh
  signin. Browser refresh credentials use HttpOnly cookies; native REST clients
  receive opaque refresh tokens. Signup, verification and password reset return
  completion results and require signin. Password changes/reset revoke device
  sessions.

- Entries with payment receipts derive paid status from their recorded total and
  reject manual paid overrides, currency changes and deletion of their payment
  history.

- Standardized production Node images on Node 24.15.0 Bookworm slim and moved
  client router devtools to development-only dependencies.

### Fixed

- Restore server type checking by explicitly returning the required OAuth access
  token field from `saveToken`.

- Align Vitest helpers and client TanStack runtime dependencies with their peer
  requirements so workspace peer checks pass.

- Synchronize the board's Vue I18n 11 dependency and workspace lockfile for
  frozen CI installs.

- Restrict entry adjustment reasons to event staff and reject adjusted totals
  that exceed the database amount limit before saving.

- Board: completed MS/NC athletes remain visible when the start list is hidden
  and respect alphabetical result modes and hidden result times.

- Board: rows with an `updatedAt` in the future are no longer permanently
  highlighted as recently updated.

- Mobile category settings keep the navbar and tabs within the viewport while
  allowing horizontal scrolling inside the category table.

- Mobile live results reserve enough category column width to display complete
  four-character class badges.

- Club result tables use their full width when multiple categories are shown and
  the Start column is hidden on mobile.

- Entry-list cash confirmations refresh received-payment reports and identify
  the desk; legacy paid cash without a receipt can be explicitly recorded.
  Reports also pick up external POS receipts while visible and when returning to
  the tab.

- Marking a cash entry paid now records its outstanding balance as a CASH
  receipt, so manual cash settlements appear in payment reports without
  duplicate receipts on repeated settlement. POS callers can supply an optional
  device identifier.

- Deleting an event or all its data no longer fails with 409 "Cannot delete
  event data containing payment receipts"; receipts are deleted with the event.
- Provisional radio placement stays after faster comparable finishers even when
  earlier finishers have missing splits.
- Entry insight charts, totals and exports stop at race day or today and exclude
  entries beyond that cutoff.
- Bank-import payments no longer show an invented time: `paidAt` is the server
  match time, the bank booking day is returned as `bookingDate` and shown
  date-only; existing bank receipts are migrated.
- Late SRR punches no longer overwrite a closed result (IOF XML/MOP import or
  readout); only a readout can still correct it.
- Finish punches no longer change the status of NotCompeting competitors; finish
  time and race time are still recorded.
- Restore desktop entry category occupancy badges and birth-year ranges.
- Restore missing entry class occupancy and remaining-place translations in all
  six locales, fixing the client type check and untranslated card labels.
- Deliver bank payment pushes to all registered devices in batches and expose
  the connection transaction pagination cursor in OpenAPI.

- Restore compact mobile result tables that fit phone displays, with bounded
  responsive typography and horizontal scrolling only on very narrow screens.

- Entry forms hide interval start slots already selected in the local cart and
  reject duplicate cart additions for the same event, category and start time.

- Email logos use the instance's configured public frontend URL instead of the
  hard-coded production host, including entry, verification and reset emails.

- QR payment confirmation emails embed the QR PNG as a CID attachment so mail
  clients do not strip its image source as an unsupported data URL.

- Result and split table headers stay visible below the navbar during scrolling,
  retaining horizontal alignment and interactive sorting on mobile and desktop.

- Session renewal uses a separate rate-limit budget and honors shared browser
  cooldowns after HTTP 429, preserving usable access tokens during recovery.

- Raise GraphQL headroom from 30 to 600 requests/minute and isolate verified
  user/event budgets; reserve independent upload and session budgets and align
  API/Helm defaults so polling and navigation do not block file imports.

- Restore compact result and split table rows, including on mobile, by removing
  oversized row heights introduced with background refresh scroll preservation.

- QR payment settings accept Czech domestic bank accounts (including prefixes)
  alongside IBAN, validate checksums and normalize stored/generated payment
  instructions to IBAN, including previously saved domestic accounts (Fixes
  #601).

- Replace nonfunctional `spayd://` payment links with PNG QR sharing/download in
  checkout and entry detail, and standard entry-detail links in QR emails.

- Session restoration and account changes no longer interrupt event loading with
  “Store reset while query was in flight”; Apollo caches are isolated per
  authentication scope while token renewal preserves active queries.
- Fix client production builds by checking Playwright specs and React browser
  fixtures in the browser TypeScript project instead of the Node tooling
  project.

- Preserve result and split table scroll positions during background refreshes,
  reconnects and live reordering, with stable columns and retained data on
  transient errors.

- Serialize StartList reservations across orders and competitors, atomically
  transfer reservations during processing, and return 409 SLOT_TAKEN for slot
  conflicts while preserving PUT semantics. Other modes allow shared times.

- Preserve authoritative competitor updates and IOF/MOP snapshots over earlier
  punch observations, consuming pending punches on the previous/current cards so
  retries and delayed assignment cannot restore superseded data.
- Resolve sign-in user timestamps and activation metadata, return authentication
  errors before reading entry payment updates, and clear empty competitor notes.
- Consume and restore competitor start slots atomically across time and class
  changes; exclude occupied, reserved and duplicate times from availability.
- Document entry prerequisites, unconfigured-entry conflicts, fee shapes and
  late-entry surcharges, and personal data in QR payment messages.

- Seed required countries, currencies and the Orienteering sport after
  deployment migrations, preserving reference IDs and excluding optional event
  creation.
- Installed `wget` in the API image so Docker Compose healthchecks can run.
- Pre-created client and board `runtime-config.js` files owned by the Nginx
  runtime user so startup scripts can write them without permission errors.

### Removed

## [1.3.1] - 2026-05-05

### Fixed

- Prevented the home page map from crashing when Leaflet marker clustering is
  unavailable or initialized through an incompatible runtime namespace.

## [1.3.0] - 2026-05-05

### Added

- Home page overview tab with contextual event ordering and infinite scrolling.
- Import-state tracking for IOF uploads, including detection and skipping of
  identical uploaded files.
- In-memory XSD schema cache for upload validation with a 24-hour TTL.
- Proper author resolution, team external IDs, split extraction, and duplicate
  split protection in the IOF XML import pipeline.
- Windows-friendly development script variants for local workspace tasks.

### Changed

- Refactored the IOF XML import pipeline and related upload handling for more
  reliable competitor, organisation, class, and split processing.
- Normalized competitor organisation handling, including extended organisation
  short-name support.
- Improved admin event and user management flows, including API coverage and
  authorization tests.
- Improved event change detection on the server.
- Merged event date and zero time into a single event date-time field across the
  client, server, GraphQL API, and database schema.
- Improved mobile event results layout, category switching, competitor names,
  club names, and split table presentation.
- Shared home event list rendering components for the home page views.
- Consolidated IOF publish notifications to class-level handling.
- Updated Swedish translations.
- Updated production and development dependencies, including Hono, Apollo
  Client, Prisma, TypeScript ESLint, Prettier, and repository model/tooling
  settings.

### Removed

- Outdated MRB development assets.

## [1.2.0] - 2026-04-22

### Added

- GraphQL queries and mutation for O-Checklist app
- RESTful API endpoints for start changes
- Event protocol
- User authentication using JWT
- Ranking processing on-the-fly

### Changed

- REST API URL redesign to common standard
- Release automation now publishes tags and GitHub Releases without pushing
  generated commits directly to protected `main`; the root `package.json`
  version is synced through a follow-up PR.

## [1.0.0] - 2023-11-05

Features:

### Added

- fetch events, classes, competitors with results
- upload iof-xml 3 file with entries, startlists, results
