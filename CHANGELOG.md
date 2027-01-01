# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Cross-Class Duel in the split analysis: compare competitors of different classes
  on the course legs they really share, with per-leg differences, totals over
  identical legs and a cumulative chart. The signed-in user's result (linked ORIS
  account) and favorites are preselected. Also available to AI connectors as
  `compare_across_classes`.
- Performance report for any competitor with published splits: estimated time losses by
  leg, strongest legs, position progression, deterministic insights and the
  method behind them; linked from results and splits, with a **My performance** action
  for users with a linked ORIS account. A leg of zero length is now treated as
  missing timing by race analytics, including the MCP tools.
- Organization owners can archive an organization. Events, results and payments
  are kept; the identifier and the ČSOS club verification are released so the
  organization can be created again.
- New organization: company ID fills the legal data from ARES; users with a
  linked ORIS account get their club prefilled.
- Organizations of ČSOS clubs verified by a club member show a Verified badge.
- About page: Jan Sháněl is listed among the contributors.
- The category results header shows the course climb next to the length.

- Client: Romanian language in the language selector, with Romanian plurals and date
  formats.
- Board: Romanian language, translated by the Weblate community. Strings not yet
  translated fall back to English.
- Spectator reactions on result rows (#707, ADR 0035): eight reactions with live
  counts and a flight animation shown beside the club name (after the name from
  `lg`) without changing row height, a picker opened by hovering the name (mouse) or
  long-press (touch), a click on the summary listing each received reaction with
  its count, per-event organizer settings (on/off, negative policy with positive-only
  default for youth classes, require sign-in) and aggregate-only storage;
  per-viewer records are deleted 7 days after the event.
- Single event ownership (ADR 0034): the `OWNER` membership is the only owner;
  the database refuses a second owner. Ownerless events (missing or deleted
  creator, deleted owner) are queued in `EventOwnershipReview` instead of being
  assigned to a guessed account.
- Offline commands run under the event-wide write lock and carry optional
  `authorityEpoch` and `dataEpoch`; stale commands are journaled as
  `AUTHORITY_EPOCH_STALE` or `DATA_EPOCH_STALE` and never applied. The change
  feed returns `resetRequired` after a data reset. `OperationCommand` stores
  both epochs.
- The organizer workspace shows the roles of the user and the organization
  next to each event and also lists events granted by organization roles
  (GraphQL `OrganizerEventSummary.myRoles`, `myOrganizationRoles`,
  `organizationName`).
- Real-database CI: ownership, offline concurrency, payments, race office,
  punches, start lists and a populated-database upgrade test run on MariaDB.
- AI connector over the Model Context Protocol at `POST /mcp` (off by default,
  needs Redis): OAuth 2.1 with PKCE, resource indicators, dynamic client
  registration and client ID metadata documents; 31 tools for event discovery,
  published results, split analytics, favourites, entry drafts, entries and
  cancellations approved by the user in OFeed, and organizer configuration with
  preview and apply. Publication rules, result list modes and split publication
  apply to every tool.
- Profile tab "AI assistants" to see and disconnect connected assistants and
  their usage; consent page `/connect/consent` and approval page
  `/connect/approve/{id}`.
- Admin › AI connector: usage overview, users, applications, tools, limits,
  retention and kill switch; REST under `/rest/v1/admin/mcp`.
- Distributed rate limits and daily/monthly usage quotas for the connector,
  Prometheus metrics, optional ServiceMonitor and PrometheusRule in Helm and a
  Grafana dashboard.

- Event creation in two steps: general information, then the data source
  (OFeed, ORIS, QuickEvent, MeOS or other IOF XML software) with an
  explanation of what it means. `POST /rest/v1/events` accepts `dataSource`
  and an `Idempotency-Key` header; the event and its source are saved
  together.
- Guided setup per data source (`/events/{id}/manage/setup`) and a panel after
  creating an event. The checklist names the next step, can be hidden per
  event and gains the steps "Connect the timing software", "Synchronize with
  ORIS" and "First data transfer", which wait for the source instead of
  becoming overdue.
- Settings › Data source shows how QuickEvent, MeOS or other software connect
  and what OFeed has received (GraphQL `eventSourceConnection`).

- Readout: SPORTident Reader BT can be connected over Bluetooth (Chrome and Edge)
  next to USB stations. A SIAC is read with its battery state.
- Split receipt in the style of QuickEvent and MeOS: registration, course length,
  split and leg places, loss per leg, finish leg, current place of the finished,
  time behind the leader, loss to the best splits, pace, rental card and SIAC
  battery. For 80 mm and 58 mm paper, through the browser or directly to ESC/POS
  printers on a serial port or paired over Bluetooth. The receipt endpoint returns
  the new values; `timing.readout.record` accepts `evidence.battery`.
- Readout: split receipts can be printed on Epson network printers with ePOS-Print
  (for example TM-T20III and TM-T20IV Ethernet) without a dialog. The page reports
  paper out, an open cover or a printer that does not respond.
- Readout: automatic printing prints every card read on the device, also when cards
  follow quickly one after another, and names the cards it could not print.
- Settings › Courses & controls: with data source OFeed, courses (name, length,
  climb, order of controls, classes) and controls (code, name, radio control) can
  be created, edited and deleted. A control can have an alternative code of a
  replacement unit; punches at both units are valid. Saving re-evaluates cards
  already read. GraphQL `eventCourses`, `controlCreate`, `controlUpdate`,
  `controlDelete`, `courseCreate`, `courseUpdate`, `courseDelete`; migration
  `20261216200000_control_alternative_code`.
- Settings › Classes: with data source OFeed, classes can be created, renamed and
  edited in a dialog; deleting is available there too. The name is unique in the
  event. Creating, renaming and deleting are recorded in the audit log. GraphQL
  `classCreate`, `name` in `UpdateClassInput`.
- OResults integration (Settings › Integrations) for events with data source
  OFeed or ORIS: OFeed sends the start list and live results there as they change.
  The API key of the event is stored encrypted and never shown again. GraphQL
  `eventIntegrations`, `saveEventIntegration`, `removeEventIntegration`,
  `requestEventIntegrationUpload`; migration `20261216180000_event_integration`.
- Start list page: a start can be dragged onto another start of the same class,
  in the start table and in the view by class, to swap their start times, or
  onto a vacant slot of the class to move there, the original time becoming a
  vacant slot (editable revisions only; the edit dialog stays the keyboard and
  touch alternative).
- Reports (Sestavy): the start list for the starter (group by start) is divided
  by start intervals; each has its own line with the time relative to start 00,
  the time of day and the number of competitors, and is never cut by a page end. It is
  printed in small type with tight rows to save paper.
- Reports (Sestavy): the start list and the results can be printed in two
  columns of the A4 sheet with the groups flowing from one column to the next (a
  group that continues in the next column has no repeated head). The break
  before the next group is selectable (right after the previous one, automatic,
  new column, new page; automatic keeps a class whole when it fits a column and
  the current one is at least half full) and applies to one column as well; it
  replaces the "each group on a new page" checkbox (the link parameter `pages`
  still works). The start list can show the vacant start slots and the start
  time as the time of day or relative to start 00 (`M:SS`). GraphQL
  `eventReport` returns `zeroTime` and `vacancies`.
- Start list page: findings and, with a class selected, the rows of the start
  table are coloured by rule, each rule with its own colour, with a legend and a
  tooltip that explains the rule. The finding `COMPLIANCE_NOT_CLAIMED` has a
  translated name.
- Start list draw: an event can have several starts (start name of the class), a
  corridor takes any number of competitors in one start interval unless it has a
  limit (`maxPerStart`), and classes can be left out of the draw
  (`skippedClassIds`). The draw avoids exceeding the limit and starting two
  classes to the same first control at the same time and start. New findings:
  `START_CORRIDOR_OVERLOADED`, `START_SAME_FIRST_CONTROL`, `START_CLASS_GAP` and
  `START_SAME_TIME_IN_CLASS`, which replaces `START_CORRIDOR_COLLISION` (GraphQL
  `generateStartList` inputs `starts`, `corridors.maxPerStart`,
  `skippedClassIds`).
- Start list page: the draw form groups corridors by start (own beginning, "Max.
  per interval"), sets the draw method for all classes at once and can leave
  classes out of the draw. New views "By interval" and "By class" show
  overloaded intervals, the same first control, gaps in the class grid and
  clubmates one after another, and print through the report sheet.
- The start of a class is editable in the event settings, tab "Categories"
  (column "Start", GraphQL `classUpdate` input `startName`). Classes with the
  same name start together; an empty name means the only start of the event.
- Event management dashboard (`/events/{eventId}/manage`): quick navigation, a
  checklist of what is set up and what is missing, and a timeline with event
  dates and recommended deadlines (GraphQL query `eventOverview`, needs
  `event.read`). The step "Device check" (30 minutes before the first start) is
  done when all devices of the event communicate.
- Race office (`/events/{eventId}/manage/office`) works like a point of sale
  (ADR 0029): the cash desk opens first, new entries and changes of one customer
  form one transaction with one payment, the QR code of the whole amount shows
  at once. The screen lists everybody entered and the orders waiting for
  approval, which the office can process. GraphQL `officeTransactionCreate`,
  `officeCompetitors`, `officeOrders`, `officeQrPayment`. The owner, the event
  director and timing (`cashdesk.optional`) work without an open cash desk, but
  without cash. The roles race office and cash desk both enter, change and
  collect.
- Race office: a new entry names who already has the registration or the card
  and asks when the same name is entered already. Rented cards are chosen from
  the free ones, a class change checks the age limit, and clearing or leaving an
  unsaved transaction asks first.
- Events with OFeed or ORIS as the data source take entries into classes with a
  start list before the draw: without a start time, up to the class limit (entry
  availability `classes[].startTimeRequired`).
- Race office: refunds or receipt corrections (offline command
  `payment.compensate`, needs `payments.refund`). The search also finds clubs
  and bib numbers. A refund is a negative receipt, so payment lists can contain
  negative amounts (ADR 0026).
- Cash desk operators can return money up to a limit per entry that the owner or
  the event director sets in the event settings, tab "Team" (GraphQL
  `eventCashdeskSettings`, `setEventCashdeskRefundLimit`). Without a limit only
  the owner and the event director return money, as before.
- Print reports ("Sestavy", `/events/{eventId}/manage/reports`): start lists by
  class, club or start, results, split times, competitors possibly on course,
  outstanding payments and the cash desk closing. The preview is the printed A4
  sheet; every report can be saved as CSV. Needs `reports.print` and the read
  permission of the data (GraphQL query `eventReport`).
- Organizer page for start lists (`/events/{eventId}/manage/start-list`): draw
  form with corridors, rule findings, timeline per corridor, keyboard-accessible
  table, edits of a draft, publication and lock.
- Section navigation of one event on the start list, report, race office and
  readout pages; it shows only the sections the user can open.
- Start list revisions (server and GraphQL API): draw start times for classes
  with the start mode "start list" by seed and ruleset, edit drafts, publish one
  revision into start times, bibs and vacant slots, and lock it against office
  changes. Needs the data source OFeed or ORIS; a refused publication writes
  nothing (ADR 0025). When the start list comes from another application
  (QuickEvent, MeOS, an uploaded IOF XML StartList or existing start times),
  OFeed does not draw and says why (`START_LIST_EXTERNAL`).
- Card readouts set the competitor's result like an uploaded IOF XML result
  list: status (OK, mispunch, did not finish, did not start on an empty card),
  start, finish, time and splits, evaluated against the class course with
  referee decisions. Organizer statuses (not competing, disqualified, withdrawn,
  …) are kept; events whose results come from QuickEvent, MeOS or other IOF XML
  software are not changed. The GraphQL subscriptions publish the competitor and
  its class results after every readout.
- The readout page shows the split receipt of the card just read with the
  result, place and the reason of a fault (for example the missing control), a
  result column in the OFeed readouts, and optional printing of the receipt
  after each readout (80 mm) or on demand
  (`GET /rest/v1/operations/events/{eventId}/manage/readouts/{readoutId}/receipt`).
- The split receipt on the readout page and its print show the check time read
  from the card, also for earlier readouts.
- Card readouts delivered as punches (`source: READOUT`) now evaluate the run
  against the course like a web readout instead of always setting OK, and no
  longer overwrite organizer statuses such as disqualified or withdrawn (not
  competing was already kept).
- Remove a wrong readout on the readout page (with confirmation and an optional
  reason): the competitor's status, times and splits return to the previous
  readout or to the state before the first readout; organizer statuses stay. The
  evidence is kept as voided (command `readout.void`, ADR 0024, migration
  `20261215100000_card_readout_void`).
- Export IOF XML 3.0 start lists, results (with splits), course data (with
  control positions) and entry lists (Settings › Data source,
  `GET /rest/v1/events/{eventId}/exports/iof/{document}`). The files validate
  against the official IOF.xsd, name `OFeed <version>` as creator, carry ORIS
  and CZE registration ids so ORIS recognises competitors, and keep OFeed-only
  data in `Extensions` (`https://ofeed.live/xml/extensions/1`). Each document
  needs its read permission.
- Check manual competitor `externalId` writes (REST, GraphQL) against the event
  data source: OFeed and ORIS events refuse them
  (`409 EXTERNAL_ID_NOT_ALLOWED`), the other sources refuse an id another
  competitor of the event has (`409 EXTERNAL_ID_TAKEN`).
- ORIS synchronization links ORIS entries to competitors already in OFeed (same
  registration number, else same name within the class) instead of creating
  duplicates; entries that match several competitors are blocked
  (`AMBIGUOUS_MATCH`) and nothing is created.
- Add the event data source (event settings tab "Data source"): OFeed, ORIS,
  QuickEvent, MeOS or other IOF XML 3 software is the system of record for
  classes, competitors and results. Only its channel may write them; IOF XML
  start/result lists and the ORIS synchronization are refused with
  `409 DATA_SOURCE_MISMATCH` and MeOS pushes with `ERROR` when another system
  owns the event, so a second system can no longer create duplicates. The source
  cannot be switched to a system that could not keep existing data in sync
  (`DATA_SOURCE_LOCKED`); the settings suggest the source from the data already
  present and disable locked sources; only deleting all event data unlocks them
  (it now also removes ORIS class and competitor links). Events without a source
  accept IOF XML and MeOS as before; the ORIS synchronization runs only for
  source ORIS (migration `20261214160000_event_data_source`).
- Add ORIS synchronization of classes and competitors (event settings tab "ORIS
  sync"): a dry-run preview of creates, updates, conflicts and cancellations,
  per-field conflict decisions, a confirmed apply that refuses to run when the
  data changed since the preview, and import history. Withdrawn entries are
  cancelled (`DidNotEnter`), never deleted, and competitors with payments, start
  times, readouts or results are never archived. New endpoints under
  `/rest/v1/external-sync` and tables `ExternalRecordLink`, `ExternalSyncRun`
  (migration required). ORIS is the source of the event data: the sync also
  takes event details (name, organizer, place, GPS, ranking, start time),
  creates missing classes and updates class parameters (length, climb, controls,
  fee, age, gender), and sets competitor nationality and club. Conflicts can be
  resolved one by one or all at once with "Take everything from ORIS" (migration
  `20261214140000_external_sync_event_entity`).
- Add the race office (`/events/{id}/office`): search competitors and entries by
  name, registration, card number or payment reference; change SI cards; open a
  cashdesk, collect cash or QR payments and close it with the counted cash.
  Actions are saved on the device first and synchronized; the server computes
  the closing difference once every receipt has arrived. New REST endpoint
  `GET /operations/events/{eventId}/manage/office/search`.
- Add `@repo/event-core`: versioned CZ OB 2026 and Soutěžní řád 2026 rules, a
  typed permission registry, start list drawing (random, club separation,
  balanced club distribution) with validation, a timing and result engine with
  whole-second, tenth or hundredth precision, a SPORTident protocol codec with
  simulator (not yet verified on hardware) and offline sync primitives.
- Add organizer organizations, members, invitations, bank accounts, ARES
  confirmation, event staff roles, audited ownership transfer and per-event
  timing precision (GraphQL).
- Add the offline operation journal: idempotent command ingestion, change feed
  and signed offline grants under `/rest/v1/operations`.
- Add the browser offline journal: commands are saved in IndexedDB before they
  are sent, synchronized with retries and shown in a connection indicator that
  does not rely on `navigator.onLine` alone.
- Add the organizer workspace: workspace switcher, organizations with members,
  invitations, bank accounts and ARES confirmation, plus Team and Timing tabs in
  event settings (staff roles, invitations, ownership transfer, timing
  precision).
- Add the readout workstation: SPORTident cards are read over Web Serial
  (Chrome/Edge) or a built-in simulator, saved offline first, and unknown cards
  can be assigned to a competitor. Real station hardware is not yet verified.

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
- MeOS MOP upload stores the course length and climb of a category.

### Changed

- New organization: the field "Address (slug)" is now "Short code (identifier)"
  with an example.
- Splits table: on mobile the club is always shown in small text under the
  competitor name, without widening the column. The "Show clubs" button is
  removed.
- `Event.authorId` becomes the Prisma field `createdById` (historical creator,
  never used for authorization) on the unchanged database column `authorId`, so
  the migration needs no column rename during rollout. GraphQL `Event.authorId`
  stays as a deprecated alias.
  Ownership transfer is atomic, bumps the authority epoch, revokes the event
  Basic credentials and no longer keeps the former owner as director unless
  `keepPreviousOwnerAsDirector` is set.
- Account deletion deletes only events the account currently owns; events
  transferred away survive, organization events are never deleted and a vacated
  event is audited (`event.owner.vacated`).
- Organizer e-mail, notifications, unpublished-event access, embargoed splits
  and favorites follow current permissions; a former owner receives nothing new
  and sees no protected history. Entrant confirmations are unchanged.
- The event-management navigation derives access from `myEventAccess`, not from
  the creator.
- `hundredthPrecision` stays replaced by `timingPrecision`; the public REST
  detail keeps a derived deprecated `hundredthPrecision`.

- Settings: the Data source tab follows General; the QuickEvent and MeOS
  connection details moved there from General › Integrations. Files and
  Classes say when another system owns the data.
- `POST /rest/v1/upload/iof`: start and result lists for a QuickEvent event are
  accepted only from the QuickEvent connection (event id and password); a
  signed-in user gets `409 DATA_SOURCE_INTEGRATION_ONLY`.
- `POST /rest/v1/events` enforces its request validation (`422`).
- Card readout is closed for events with QuickEvent, MeOS or IOF XML software as
  the data source; the server refuses their readouts.
- Event management pages moved under `/events/{eventId}/manage/...` (settings,
  start-list, office, readout, reports, report, insights); the former paths
  redirect and keep query and hash. Entries stay at `/events/{eventId}/entries`
  (ADR 0028).
- Texts and i18n keys say "akce" / "event" instead of "závod" / "race" (cs, en).
  Renamed: GraphQL enum `EventTaskPhase` values `BEFORE_EVENT` and
  `AFTER_EVENT`, start list error code `START_LIST_EVENT_STARTED`, and the keys
  of the entry report.
- The event information no longer repeats the ORIS link; the badge in the event
  header stays.
- The public event page has one link "Event management" instead of eight; event
  staff see it too. Entries, insights, the change log and the event settings now
  use the same side navigation as the start lists. URLs are unchanged, and
  orders opened with a signed link stay public.
- The splits tab shows the same "no data available" alert as the results tab
  (title and message) when the event has no classes or no split times.
- Replace the event's `hundredthPrecision` flag with `timingPrecision`
  (`SECONDS`, `TENTHS`, `HUNDREDTHS`). The migration keeps events that used
  hundredths on `HUNDREDTHS` and drops the column. REST create/update accept
  `timingPrecision` and reject values the event ruleset forbids; GraphQL
  `Event.hundredthPrecision` is removed in favour of `Event.timingPrecision`;
  the public event detail still returns a derived `hundredthPrecision`
  (deprecated). The General tab no longer shows the old toggle; precision is set
  in the Timing tab.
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
- Restyle the split table like the results table (flat rows, plain right-aligned
  times, text-colour highlights, quieter sorting), fill the container width when
  a class has few controls, and add rank and the cumulative finish time to the
  finish leg. Split tooltips share one layout with the loss to the fastest or
  leader (or the lead over the next) and the loss or lead against your
  favourites who ran the same controls.
- Keep every phase of the home page arena scene visible instead of highlighting
  them in turn, drop the rotating phase captions and make the GPS runners,
  course, radio waves and split bubbles more pronounced.
- Redesign the whole client with the "Split" visual identity: design tokens and
  Archivo font, new app shell with bottom navigation, landing page, event
  discovery, event detail, results and splits, account, organizer and admin
  screens. Rename the product to OFeed in all copy. Associate form labels with
  their inputs and localize sidebar and table labels. Replace the browser's
  native date, time, date-time and month inputs with app-styled pickers, and
  flag entries closing within three hours in orange. Give empty event states
  context-specific copy, a swaying control flag and, in the LIVE panel, the
  original arena drawing as an animated background. Print category results as a
  dedicated report with a QR code to the class, and restyle the entry settlement
  PDF in the OFeed design. Refs #705.
- Move the OFeed IOF XML extension namespace to
  `https://ofeed.live/xml/extensions/1` while keeping the previous URI readable
  during the transition.

- Publish stable releases after green main CI and RCs on demand from develop.
  Publish matching GHCR images, protect release tags, and roll stable release
  notes into the changelog through a pull request.

- Show provider logos and localized sign-in labels on the sign-in page.

- Sign new accounts in automatically after registration in the web client, using
  the regular sign-in and device session; fall back to the sign-in page with an
  "account created" notice when that fails. Refs #718.

- Open competitor favorites from the event actions after the first selection.
  Tap a competitor's name on mobile to manage favorites without widening the
  results table. Refs #293.
- Organizer organization settings: countries and currencies are picked from
  code lists instead of typed as codes.

### Fixed

- Entry order list shows the promo discount percentage and amount under the
  order total, so a reduced or zero total is explained.
- Mobile menu offers Admin zone (administrators), issue reporting and log out;
  they were unreachable below the `md` breakpoint.
- About 870 French client translations from Weblate, mainly for administration,
  event settings, results, splits, profile and sign-in. Strings that Weblate had
  stored under the wrong keys were matched back to the right ones, and the
  remaining strings, mainly device status, were translated.
- Board: the winner commentator no longer starts with an outdated class list right
  after the displayed classes change.
- IOF XML upload: a start or result list uploaded at the same time as the course
  import no longer fails with `Class_event_external_uq`; it continues with the
  class created by the parallel request.
- Ownership transfer, organization move, role change and member removal verify
  permission again under the event lock; account deletion re-reads ownership
  with locking reads; organization role changes, removals and event moves revoke
  offline grants; grant issue and revoke take the event lock.
- Offline outbox: a browser shared by several users submits only the commands
  of the signed-in user; commands queued by someone else stay pending for their
  author instead of being rejected for a foreign actor.
- Readouts: a delayed older readout no longer replaces the result of a newer
  one, and assigning a readout to another competitor restores the former
  competitor's result.
- Race office: a changed cart no longer replaces an unconfirmed transaction and
  the recovery banner appears without a reload.
- Ownerless events are listed for administrators (`ownershipReviews`) and
  resolved with `resolveOwnershipReview`; granting an owner closes the review.

- Editing an entry order that moves a start slot now takes the event lock, so a
  concurrent new order can no longer claim the same start time.
- The race office reports a repeated registration before a taken card.

- Sign-in returns to the page in `?redirect=` (same-origin paths only).
- Class fees such as 19.99 are no longer refused as having more than two decimal
  places.
- A class without a competitor limit is unlimited instead of full, in the public
  entry form and at the desk; with a start list its vacant start times are the
  limit. The entry availability (REST and GraphQL) has the new field `unlimited`;
  `availableCount` is then 9999.
- "Delete all event data" also deletes card readouts, punches and referee
  decisions.
- A cash desk session can be closed when the server refused one of its payments;
  before, the close waited for that receipt forever.
- The payment ledger of an order no longer says "unpaid" when nothing is due.
- The GraphQL competitor update returns the code of a conflict (for example
  `SLOT_TAKEN`) instead of a masked error.
- GraphQL returns conflicts, validation and not-found errors from services with
  their message and a code instead of "Unexpected error.".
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
- Radio punches of competitors with a closed result (`OK`, `DidNotFinish` and
  others) are forwarded to MeOS over MIP again. Their results do not change.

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
