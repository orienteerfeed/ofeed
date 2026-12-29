# Account actions in the mobile menu

- Status: implemented
- Issue: none (bug fix)
- Owner: pending
- Related ADRs: none

## Goal and non-goals

Signed-in users on narrow screens can reach the Admin zone, report an issue and
log out. The desktop account dropdown and the bottom navigation do not change.

## Current behavior and proposed behavior

Before: the account dropdown is hidden below the `md` breakpoint and the menu
sheet only links to the profile. After: the sheet lists the account actions
under the user's name.

## Acceptance criteria

- [x] AC-01: a signed-in user can report an issue and log out from the sheet.
- [x] AC-02: the Admin zone link is shown only to the `ADMIN` role. Server-side
      authorization is unchanged.
- [x] AC-03: log out ends the session and opens the sign-in page, as the desktop
      dropdown does.

## Edge cases

Anonymous users still see only the sign-in button.

## API and data changes

None.

## Test plan

`Shell.test.tsx` covers both roles: `pnpm --filter ./apps/client test`.

## Rollout and open questions

None.
