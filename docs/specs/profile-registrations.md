# Verified registrations in the profile

Issue: [#694](https://github.com/orienteerfeed/ofeed/issues/694).

Show the current ORIS registrations of the signed-in user in a read-only
Registrations section. Mark the profile as having a verified identity when
at least one sport has an unambiguous registration for the current year.
Email verification remains independent.

- Match the linked ORIS identity by provider user ID against the official
  federation registration cache. Show at most one registration per sport.
  Omit sports with multiple matching registration numbers.
- Show the sport, registration number, season and the last successful
  refresh timestamp. Show a distinct empty state for a missing ORIS link
  and for a linked account with no unambiguous registration.
- Reuse the weekly ORIS cache refresh for the current season. The server
  checks for due refreshes every five minutes while it has linked accounts.
  Successful exports replace the sport's snapshot atomically. A failed
  export leaves the last successful snapshot available.
- `currentUserRegistrations` requires the current user's JWT. There is no
  public status on other profiles, no user mutation and no new persistence
  or configuration.

## Verification

Cover authentication, unlinked accounts, one number per sport, ambiguous
matches, refresh failure and expiry after a successful update. Verify the
read-only card and the independent email and identity badges in the client.
