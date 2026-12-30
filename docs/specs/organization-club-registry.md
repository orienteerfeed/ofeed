# Organization prefill from ARES and ORIS, verified ČSOS clubs

- Status: proposed
- Issue: pending
- Owner: pending
- Related ADRs: none

## Goal and non-goals

Creating an organization should not require retyping data that public
registries already hold, and a real ČSOS club should be recognisable by a
"Verified" badge.

Non-goals: public badge on event pages, bank account import, admin approval of
badges, registries of other countries, periodic re-verification.

## Behavior

- The create form labels `slug` as "Zkratka (identifikátor)" with an example,
  so it is not confused with a postal address.
- An eight-digit company ID (IČO) typed into the create form fills legal name,
  tax ID, legal form and registered address from ARES. The display name is
  filled only when empty.
- A user with a linked ORIS account gets the create form prefilled with their
  own club: abbreviation (from the registration number `CHC8901` -> `chc`),
  name, IČO, website, e-mail, phone and address. ARES data wins for legal
  fields. Values the user already typed are never replaced by this prefill.
- An orienteering club organization is verified when its IČO equals the IČO
  ORIS lists for a club in which the acting user holds a registration. It is
  checked after creation and on demand (`verifyOrganizerClub`).

## Acceptance criteria

- [ ] AC-01: the slug field label and hint do not mention an address.
- [ ] AC-02: a valid IČO fills the legal fields; unknown IČO or an ARES outage
      shows a message and leaves the form editable.
- [ ] AC-03: a user with an ORIS registration sees their club prefilled; others
      see the empty form.
- [ ] AC-04: a member creating an organization with the club IČO gets
      `clubVerifiedAt`; a non-member with the same data does not.
- [ ] AC-05: one ČSOS club has at most one verified organization.
- [ ] AC-06: changing IČO or kind removes the verification.
- [ ] AC-07: an ORIS outage never blocks creating an organization.

## Edge cases

- Another IČO typed after a prefill: untouched prefilled values are cleared.
- A late club prefill is ignored if the user already typed another IČO or chose
  another organization kind.

- Registration cache not yet synced for the new year (for anyone): the previous
  year is used. After the sync, a user without a registration has no club.
- The abbreviation is already taken as a slug: the usual conflict error.
- Verification proves club membership, not a mandate to act for the club.
  Display and legal name stay editable after verification.

## API and data changes

- `OrganizerOrganization` gets `clubRegistry`, `clubAbbr`, `clubVerifiedAt`,
  `clubVerifiedById`, unique on (`clubRegistry`, `clubAbbr`).
- GraphQL: queries `myCzechClubPrefill`, `businessRegistryLookup(companyId)`;
  mutation `verifyOrganizerClub(organizationId)`; all require a signed-in user.
- Personal data: ORIS `getClub` also returns the contact person, the club
  leader and section contacts. They are discarded at the parser and never
  stored or logged. The club e-mail and phone are often personal; they are only
  offered for the user's own club and stored only if the user saves the form.
  `clubVerifiedById` is retained with the organization for audit.

## Test plan

- Server Vitest: ORIS mapping drops contacts, membership check, badge rules.
- Client Vitest: ARES fill, club prefill, badge rendering.
- `pnpm type-check`, `pnpm type-check:graphql`, lint.

## Rollout and open questions

- Open: there is no way in the app to revoke or move a badge, so any club member
  can hold it, including one without a mandate. Removal currently needs a
  database change. A platform-admin revoke action is the proposed follow-up.
