# Archive an organization

- Status: implemented
- Issue: not created; external issue creation is restricted in this workspace.
- Related ADRs: 0019 (organizer tenancy), 0034 (event ownership).

## Goal and non-goals

An organization owner can remove an organization that is no longer used (for
example a duplicate created from the ARES/ORIS prefill) without losing events,
results or payments, and can create the organization again afterwards.

Non-goals: hard delete, restore from the app, converting events to personal
events on archive, deleting event data. Restore and hard delete of an
organization without events are possible follow-ups.

## Behavior

- Only a member with the `OWNER` role may archive (`organization.delete`
  permission). Administrators and platform administrators cannot.
- Archiving sets `archivedAt` and in the same transaction:
  - renames the slug to `<slug>-archived-<organization id>` (slug part cut to
    fit 64 characters), releasing the slug; new slugs may not contain
    `-archived-`;
  - clears `clubRegistry`, `clubAbbr`, `clubVerifiedAt`, `clubVerifiedById`, so
    the ČSOS club can be verified again by a new organization;
  - deletes the organization's integrations (`OrganizerIntegration`);
  - revokes pending invitations;
  - writes an `organization.archive` audit row (ids and counts only).
- Archiving is refused (409) while any event of the organization has no event
  owner, because the organization's roles stop applying and nobody could manage
  that event. Assign an owner to each event first.
- The owner role is verified again under the organization lock. Archive and
  invitation acceptance run `ReadCommitted`, so reads after the lock see rows
  committed while waiting for it.
- Offline authority derived from the organization ends: the `authorityEpoch` of
  every event of the organization is advanced (event rows locked in ascending id
  order), so offline grants and pending commands issued before are refused.
- Members, bank accounts and events are kept. The organization is not found for
  its former members (404); it is absent from `myOrganizerOrganizations`.
- Organization roles no longer apply on its events, in access checks, event
  lists and staff notification recipients. Staff with a direct event role keep
  that access, so a running event is not interrupted.
- The UI shows a "Danger zone" card on the Details tab to owners only. The owner
  must type the organization slug to confirm.

## Acceptance criteria

- [x] AC-01: a non-owner receives 403 and nothing is written.
- [x] AC-02: archiving frees the slug and the club binding.
- [x] AC-03: integrations are removed, pending invitations revoked, an audit row
      is written.
- [x] AC-04: archiving an archived organization returns 404.
- [x] AC-05: an archived organization grants no organization-level access, on
      the organization or on its events.
- [x] AC-06: archiving is refused while an event has no event owner.
- [x] AC-07: the button is visible to owners only; confirm is enabled only after
      the slug is typed.

## Edge cases

- The same slug or club is used by a new organization after archiving: allowed;
  the archived slug carries an id suffix and stays unique.
- Events of the archived organization keep only their direct event staff; an
  event owner may move them (`assignEventToOrganization`).
- Accepting an invitation while the organization is archived: the invitation is
  re-read under the lock and refused (404).
- Concurrent archive and member change: serialized by the organization row lock.

## API and data changes

- GraphQL mutation
  `archiveOrganizerOrganization(organizationId: ID!): Boolean!`.
- No schema migration; `archivedAt` already exists.
- Secrets: `credentialRef` rows are deleted with the integration. No Vault
  cleanup is performed by this change; the secret behind a reference must be
  removed by the operator's process.

## Data protection

Member rows (user ids), bank account IBANs and the registry snapshot stay in the
database after archiving. The retention policy is not defined (see
`docs/security/data-protection.md`, "Retention and deletion"), so no automatic
purge is added; erasure on request remains a reviewed operational procedure.

## Test plan

- Server Vitest: permission, archive effects, repeat archive, slug length,
  archived access rules.
- Client Vitest: confirmation gating, mutation and redirect, capabilities.
- `pnpm type-check`, `pnpm type-check:graphql`, lint.
