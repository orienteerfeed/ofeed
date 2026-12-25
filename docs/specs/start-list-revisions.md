# Start list revisions

- Status: implemented
- Issue: pending
- Owner: pending
- Related ADRs: [0025](../architecture/adr/0025-start-list-publication.md),
  [0018](../architecture/adr/0018-event-core-and-versioned-rulesets.md),
  [0022](../architecture/adr/0022-event-data-source.md)
- Related specs: [Start slot integrity](start-slot-integrity.md),
  [Regulatory traceability](regulatory-traceability.md),
  [Event print reports](event-print-reports.md)

## Goal and non-goals

Organizers draw the start list in OFeed, compare and adjust drafts, publish one
of them as the official start times, and lock it. Every draw is reproducible:
the seed, the ruleset and the configuration are stored with the revision.

An event can have several starts and corridors that take more than one
competitor per start interval; the page shows the drawn list by interval and by
class and flags what a start list should not contain (see "Starts, corridors and
checks").

Non-goals: relays, teams, knock-out sprint, mass/wave/pursuit starts, importing
a centrally drawn start list, the start workstation (deferred, A6.2).

## Current behavior and proposed behavior

Before: the draw engine existed in `@repo/event-core`, but start times could be
set only one competitor at a time or by importing IOF XML.

After, example: the timing operator draws classes H21 and D21 into two start
corridors with a 2 min interval and 3 vacant slots per class. Revision 1 has no
blocking violation (`VALIDATED`). They swap two competitors (a new seed would
give revision 2), then publish. Every competitor has a start time, the vacant
slots are offered to late entries, and the referee locks the list.

## Lifecycle

| State        | Meaning                                                        |
| ------------ | -------------------------------------------------------------- |
| `DRAFT`      | Has blocking violations; can be edited                         |
| `VALIDATED`  | No blocking violation at the last validation; can be edited    |
| `PUBLISHED`  | Its times were written to the competitors; immutable           |
| `LOCKED`     | Published and start times frozen for the race office; immutable |
| `SUPERSEDED` | Replaced by a newer published revision; immutable              |

Generating or editing validates at once, so `DRAFT` and `VALIDATED` follow from
the result. Publishing validates again against the current entries.

## Acceptance criteria

- [x] AC-01 Generate: a seeded draw of every class whose effective start mode is
      `StartList` creates a new revision. The same entries, configuration and
      seed give the same assignments. A missing seed is generated and stored.
- [x] AC-02 A class with competitors but without a configuration, a corridor
      collision, a start outside its window and every other rule finding is
      returned as a violation with its code, strength and affected ids; nothing
      is thrown and the revision stays `DRAFT` while a finding blocks.
- [x] AC-03 Edit: move, swap, add or remove starts of a `DRAFT`/`VALIDATED`
      revision. A freed time becomes a vacant slot, a taken one stops being
      vacant. Moving a pinned start moves its pin. Published revisions refuse.
- [x] AC-04 Publish writes start times (and bibs, when the revision assigns
      them), replaces the vacant slots of the configured classes, writes
      protocol entries and an audit record, and supersedes older revisions, all
      in one transaction under the event lock.
- [x] AC-05 Publish is refused, and nothing is written, when: a violation blocks
      (`START_LIST_BLOCKED`), the revision changed since it was displayed
      (`START_LIST_CHANGED`), a newer revision is already published
      (`START_LIST_OUTDATED`), a competitor whose time would change has already
      started (`START_LIST_EVENT_STARTED`), an unprocessed order holds a slot of
      a configured class (`START_LIST_RESERVATIONS`), or a bib belongs to
      someone outside the revision (`START_LIST_BIB_CONFLICT`).
- [x] AC-06 Lock: only a published revision can be locked. A locked list is
      replaced only explicitly (`replaceLocked`) by somebody who may lock;
      otherwise `START_LIST_LOCKED`.
- [x] AC-07 While locked, changing the start time of a competitor who stays in
      the class is refused (`START_LIST_LOCKED`). Late starts reported by the
      start (origin `START`), a first start time, and a move to another class
      with a vacant slot still work.
- [x] AC-08 OFeed never draws or publishes over a start list of another
      application; see [Who owns the start list](#who-owns-the-start-list).
      `startListSetup` returns the reason (`blockedBy`) and the page shows it
      instead of offering the draw.
- [x] AC-09 Permissions: read `startlist.read`; generate `startlist.generate`;
      edit and revalidate `startlist.modify`; publish `startlist.publish`; lock
      `startlist.lock`. Staff without any of the last four see only revisions
      that were published.
- [x] AC-10 Organizer UI: timeline per corridor and a keyboard-accessible table,
      in en, cs, de, es, fr, sv.
- [x] AC-11 Several starts: the start of a class is `Class.startName`, editable
      in the event settings. A corridor belongs to one start and a class can use
      only corridors of its start. A start can have its own beginning, later
      than the common zero time.
- [x] AC-12 A corridor takes any number of competitors in one start interval
      unless `maxPerStart` limits it. The automatic placement keeps the limit
      (reserved vacant slots count); exceeding it by an edit is a warning.
- [x] AC-13 Classes can be left out of the draw (`skippedClassIds`). Publishing
      does not change their start times or vacant slots. The choice is stored
      with the revision and prefills the next draw.
- [x] AC-14 The page shows the revision by interval and by class, with the
      counts of warnings, a filter "warnings only" and printing.
- [x] AC-15 In an editable revision (`DRAFT`/`VALIDATED`, `startlist.modify`) a
      start can be dragged, in the table and in the view by class: onto another
      start of the same class (the two competitors swap their start times), or
      onto a vacant slot of the same class (the competitor moves there and the
      original time becomes a vacant slot, which the server does when a time is
      left). Either is one update with the current `contentHash`. A drop on
      another class, on itself or on a competitor without a start does nothing.
      Native drag and drop works with a mouse only; the edit dialog is the way
      for a keyboard and a touch screen.

## Organizer page

`/events/{eventId}/manage/start-list`, for event staff; actions follow AC-09.

- **Draw form.** Per start (when there are several) its beginning and
  corridors with an optional "Max. per interval"; per class "Draw", the
  corridor, interval ("2" or "1:30"), draw method, first start and vacant
  slots. The header sets the draw method or "Draw" for all classes at once. It
  starts from the shown revision. "Distribute classes" keeps classes of one
  course in one corridor of its start and balances the starting time of the
  corridors.
- **Views.** Tabs "Overview and edits" (draft, below), "By interval" (corridor
  load as `count / limit`, competitors, first control, overloaded and
  same-control intervals, the busiest interval per corridor) and "By class"
  (starts in order, inserted rows for gaps and vacant slots, clubmates one
  after another). Warnings are an icon, a colour and a text. Both views print
  through the report sheet of "Sestavy" with the revision number and a note for
  drafts.
- **Draft.** Findings (blocking first), the timeline per corridor and the table.
  Selecting a class in the timeline filters the table; everything in the
  timeline is also in the table. A start is moved to a vacant slot, swapped
  within the class, set to another time or removed in a dialog. Competitors of
  drawn classes without a start (`unassigned`) are listed first.
- **Colours of rules.** Every rule has its own colour. In the findings list and,
  with a class selected, in the rows of the table: the row is tinted by its
  first rule (blocking first), a column lists the markers of all its rules, and
  a legend names them. A marker and the info icon of a finding explain the rule
  in a tooltip. A gap in the start grid marks the first start after it. The
  colour is never the only sign: the name of the rule is text for screen
  readers.
- **Publish and lock** ask for confirmation. Replacing a locked list needs
  `startlist.lock` and is named in the question.
- Pinned starts and blocked ranges can be set only through the API. The page
  shows existing pins; a redraw from the page does not keep them.

## Who owns the start list

| `blockedBy`           | When                                                                                                                                                | Refusal                |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `EXTERNAL_SOURCE`     | the data source is `QUICKEVENT`, `MEOS` or `IOF_XML`                                                                                                | `START_LIST_EXTERNAL`  |
| `EXTERNAL_START_LIST` | OFeed has no published or locked revision, and an IOF XML StartList was uploaded or a competitor who would be drawn already has a start time          | `START_LIST_EXTERNAL`  |
| `NO_DATA_SOURCE`      | none of the above and the event has no data source                                                                                                  | `DATA_SOURCE_MISMATCH` |

- One existing start time is enough, also one entered by hand or taken from a
  vacant slot: OFeed cannot tell where it came from.
- Start times of a list OFeed published are its own, so a new draw stays
  possible.
- Start times of classes with another start mode do not count.
- A draft made before the import stays readable but cannot be published.
- The draw opens again when the start times are removed and, after an IOF XML
  StartList, when all event data are deleted (this removes the import record).

## Starts, corridors and checks

- **Start** = the distinct `Class.startName`; an empty name is the unnamed
  start. Corridors point to their start with `startLocationId`. With one start
  the draw form lists none.
- **Interval** = a concrete start time. Classes with different intervals meet
  only at common times. Classes without a first start begin at the zero time (or
  the beginning of their start) in parallel and move only for a conflict:
  corridor limit, the same first control in the same start and time, a shared
  course gap (CZ 10.2) or a blocked range.
- **First control** of a class: the first ordinary control of its course; the
  course itself when it has no controls; unknown (not compared) when course
  variants start differently.

| Finding                     | Strength       | Meaning                                         |
| --------------------------- | -------------- | ----------------------------------------------- |
| `START_SAME_TIME_IN_CLASS`  | mandatory      | two competitors of one class at the same time   |
| `START_CORRIDOR_OVERLOADED` | preference     | more starts in a corridor interval than allowed |
| `START_SAME_FIRST_CONTROL`  | recommendation | classes start to one first control together     |
| `START_CLASS_GAP`           | recommendation | a missing multiple of the interval in a class   |
| `START_CLUB_ADJACENT`       | (unchanged)    | clubmates one after another (draw rule)         |

`START_CORRIDOR_COLLISION` is no longer produced; old revisions still show it.
A reserved vacant slot is not a gap. The overview marks clubmates in
consecutive intervals independent of the draw method.

## Rules

- **Who is drawn.** All competitors of classes whose effective start mode is
  `StartList`, except the statuses `Cancelled`, `DidNotEnter`, `Moved`,
  `MovedUp`. Every such class with competitors needs a configuration. Publishing clears the old
  start time of those four so it cannot block a slot.
- **Who has started.** A competitor with a finish time, a result time, a punch
  in use, or a status other than `Inactive`, `Active`, `DidNotStart`,
  `NotCompeting`. A revision that keeps their time can still be published.
- **Ruleset and level.** The event's ruleset and competition level apply when
  set. Otherwise the draw may name them; the default is `recreational` with no
  level. They are stored with the revision, not on the event, because the event
  ruleset also decides how results are evaluated.
- **Unsupported competitions** (for example MČR, ŽA) are drawn but never
  reported as compliant.
- **Discipline.** `ULTRALONG` uses the rules for `LONG`. `RELAY`,
  `SPRINT_RELAY`, `TEAMS` and `KNOCKOUT_SPRINT`, and classes whose competitors
  belong to a team, are refused.
- **Windows.** A class start window (`startWindowFrom`/`startWindowTo`) applies
  unless the configuration sets or clears it.
- **Whole seconds.** Start times, pins and blocked ranges are whole seconds.

## Edge cases

- Entries changed after the draw: the revision reports `inputChanged`.
  Publishing validates against the current entries, so a new competitor without
  a time or a removed one blocks; the organizer edits the draft or redraws.
- Two people editing: edit and publish send the `contentHash` they saw; a
  different stored hash gives `START_LIST_CHANGED`.
- Publishing an older draft after a newer one was published is refused
  (`START_LIST_OUTDATED`); draw a new revision.
- "Delete all event data" deletes the revisions too.
- Changing a competitor's time after publication changes the competitor, not the
  stored revision: the revision records what was published.

## API and data changes

GraphQL (first-party), defined in
`apps/server/src/modules/start-list/start-list.graphql.ts`; payload rules in
`packages/shared/src/models/start-list.ts`:

- Queries: `startListSetup(eventId)`, `startListRevisions(eventId)`,
  `startListRevision(eventId, revision)`.
- Mutations: `generateStartList`, `updateStartListRevision`,
  `revalidateStartListRevision`, `publishStartListRevision`,
  `lockStartListRevision`.

`generateStartList` also takes `starts`, `corridors[].maxPerStart` and
`skippedClassIds`; a revision returns `startDefinitions`, `skippedClassIds`,
the class `firstControl` and the `organisationId` of a start. Older revisions
stay readable (the new fields have defaults). `START_LIST_ENGINE_VERSION` is
`1.1.0`: the same seed gives different times than before.

No REST change except that `PUT …/competitors/{id}` can answer
`409 START_LIST_LOCKED`. No migration: the `StartListRevision` table exists
since `20261212200000_organizer_tenancy_and_operations`.

**Personal data:** stored revisions contain competitor, class and club ids only.
Names are joined when a revision is read, so erasing or renaming a competitor
also takes effect in old revisions. Audit records contain counts and revision
numbers.

Publishing pushes `competitorsByClassUpdated` for the changed classes, and the
existing start time notifications for followed competitors apply. It does not
push `competitorUpdated` per competitor.

## Test plan

- `packages/event-core`: engine, lifecycle (existing) and data source policy.
- `apps/server/src/modules/start-list/__tests__`: service tests with an
  in-memory database for AC-01 to AC-09.
- `apps/server/src/modules/event/__tests__`: the lock in competitor updates.
- `packages/event-core` `start-grid`, allocator, validator and late entry tests
  for AC-11 to AC-13; client `start-list.overview` and page tests for AC-14.
- `apps/client/tests/pages/Event/StartList` and e2e
  `apps/client/e2e/organizer-start-list.spec.ts` (mocked API) for AC-10.

```bash
pnpm --filter @repo/event-core test
pnpm --filter ./apps/server exec vitest run src/modules/start-list
```

## Rollout and open questions

- **Entries into `StartList` classes before the draw.** OFeed requires a vacant
  slot to enter such a class. Until that changes, organizers keep the class in
  another start mode (for example `FreeStart`) while entries are open and switch
  it to `StartList` before drawing. ORIS synchronization is not affected.
- Inserting a late entry at the best position (`insertLateEntry` in event-core)
  is not exposed; late entries use vacant slots or a manual edit of the draft.
- The offline command `startList.draft.save` stays unsupported.
