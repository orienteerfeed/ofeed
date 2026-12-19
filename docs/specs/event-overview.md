# Event management dashboard and private zone

- Status: implemented
- Issue: pending
- Owner: pending
- Related specs: [Event management MVP](event-management-mvp.md),
  [Race office desk](race-office-desk.md),
  [Event print reports](event-print-reports.md)

## Goal and non-goals

The public event page has one link, "Event management". It opens the private zone
of the event: every management page shares one layout with side navigation, and
the first page tells the team what is set up, what is missing and when to do it.

Non-goals: own tasks typed by the organizer, ticking a step by hand,
notifications about deadlines.

## Acceptance criteria

- [x] AC-01 The public event page offers "Event management" to the event author,
      administrators and everybody with `event.read` in the event. Nobody else
      sees it. The earlier separate links are gone.
- [x] AC-02 Entries (list, detail, edit), start lists, race office, readout,
      insights, reports, change log and settings use the same layout with side
      navigation. The navigation hides what the user cannot open.
- [x] AC-03 Every page of the zone has a route guard; the server checks every
      operation again. URLs did not change.
- [x] AC-04 An entry order opened with a signed link from an e-mail stays outside
      the zone: buyers do not see the management.
- [x] AC-05 `/events/{eventId}/manage` shows quick navigation, the checklist with
      progress of required steps, and a timeline of event dates and open steps
      with the present day.
- [x] AC-06 A step links to the page where it is done, only if the user can open
      that page.
- [x] AC-07 All texts exist in en, cs, de, es, fr and sv.

## Steps

The state is derived from the event data. Deadlines are **recommendations of
OFeed**, not competition rules. "Setup" is the opening of entries, otherwise 14
days before the race.

| Step                   | Shown when                                   | Done when                                            | Recommended by         |
| ---------------------- | -------------------------------------------- | ---------------------------------------------------- | ---------------------- |
| Event details          | always                                       | organizer, place and country are filled              | setup                  |
| Data source (optional) | always                                       | a data source is chosen                              | setup                  |
| Connect the timing software | source QuickEvent, MeOS or IOF XML (optional for IOF XML) | a valid event password exists, for MeOS also the competition id | setup |
| Synchronize with ORIS  | source ORIS                                  | an ORIS synchronization was applied                  | setup                  |
| Classes                | always                                       | there is a class                                     | setup                  |
| Entry period           | data source OFeed or none, or a date is set  | both dates are set; optional while neither is        | setup                  |
| Payment methods        | entries in OFeed and a class with a fee      | buyers can choose a method                           | setup                  |
| Publish                | always                                       | the event is published                               | setup                  |
| Race team (optional)   | always                                       | there are at least two members                       | 7 days before the race |
| Courses                | data source OFeed, ORIS or none              | every class has a course                             | 3 days before          |
| Entry orders           | there are orders, `entries.read`             | none waits for approval or processing                | 1 day after entries close |
| Start list             | a class has the start mode "start list"      | a revision is published, or everybody has a start time | 2 days before        |
| Outstanding payments   | there are orders to pay, `payments.read`     | all are paid                                         | start                  |
| First data transfer    | source QuickEvent, MeOS or IOF XML           | a start list or results arrived (MeOS: any transfer) | none; waits for the source |
| Device check | always; optional without devices | all devices in use communicate, checked at most 2 hours before the start | 30 minutes before the start |
| Official results       | always                                       | results are official                                 | 1 day after the race   |

## Edge cases

- **Device check.** The status is the one of the [device page](live-device-status.md),
  so monitoring has to run. An earlier check does not count, because a device can fail
  before the start. After the start it counts that each device has reported since the
  check began; devices switched off after the event do not reopen the step. The
  deadline is shown with its time. Everybody with `event.read` sees the number of
  devices; only the owner and administrators can open the device page.
- **Optional steps** never become overdue and do not count into the progress.
- **Waiting for the data source** (`awaitingExternal`): the first transfer,
  and classes of an external source before they arrive, are not overdue and
  are shown as waiting. Classes of an external source cannot be created here.
- **Next action and hiding.** The checklist names the first open required
  step the organizer can do and can be hidden per event (browser preference).
  The [guided setup](event-creation-wizard.md) orders the same steps per
  source.
- **Start list from another application.** The step says that the missing start
  times have to be imported and does not offer the draw (`external`). The rule
  is in [Start list revisions](start-list-revisions.md#who-owns-the-start-list).
- **Relay teams** are left out of the start list progress.
- **The overview cannot be loaded.** The error is shown, the navigation stays.
- **Time zone.** Dates and "in N days" use the time zone of the event.

## API and data

GraphQL query `eventOverview(eventId)`, needs `event.read`. It returns counts and
dates only, no personal data. No migration. `eventSourceConnection(eventId)`
(`event.read`) returns whether credentials are configured, when they expire,
what arrived and when, and counts; never the password.

## Test plan

- Server unit tests: steps, deadlines, permissions (`event-overview`).
- Client unit tests: dashboard, navigation, event page link, order layout.
- Playwright: every page keeps the side navigation at 1440 and 390 px.
