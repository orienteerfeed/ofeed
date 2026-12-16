# 0028: Event management pages under `/events/{eventId}/manage`

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Event overview](../../specs/event-overview.md); issue pending

## Context

Pages of the event team (settings, start list, race office, readout, reports,
insights, change log) sat next to the public event page directly under
`/events/{eventId}`. The team has one navigation and one access check, but the
URL did not show it, and every route repeated its own guard.

## Considered options

1. Keep the flat routes.
2. Move the team pages under `/events/{eventId}/manage/...` with one layout
   route that runs the team check, and redirect the old paths.
3. A separate prefix for each area (`/office`, `/setup`, ...): more prefixes,
   no common guard.

## Decision

Option 2. `manage` is a layout route (`requireEventStaffAccess`); the dashboard
is its index. Pages keep their stricter guards (for example insights). A splat
route `/events/{eventId}/$` redirects the former paths (`settings`,
`start-list`, `office`, `readout`, `reports`, `report`, `insights/...`) to
`/manage/...` and keeps the query and hash; any other unknown path is "not
found".

Entries (`/events/{eventId}/entries`, `/entries/{entryId}`) stay where they
are: the order detail is also opened by entrants with a signed `access` link.
API paths (`/operations/events/...`, REST `/events/...`) do not change.

## Consequences

- New team pages go under `manage`; public pages stay outside it.
- Bookmarks, e-mails and notifications with the old paths keep working through
  the redirect; it can be removed after a release or two.
- The prefix makes the internal zone easy to recognise in logs, cache rules and
  `robots`.
- The sidebar link "Entries" still points outside the prefix until the entry
  pages are split into entrant and staff routes.
