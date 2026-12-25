# 0019: Organizer tenancy and granular event RBAC

- Status: proposed
- Date: 2026-12-14
- Deciders: pending
- Issue / spec: [event management MVP](../../specs/event-management-mvp.md)

## Context

Events were owned by a single user (`Event.authorId`) and every protected
operation checked "owner or admin" (`utils/authz.ts`). Running a competition
needs a team (director, referee, timing, start, finish, office, cashdesk) and
organizers that are legal entities (clubs, federations, companies) with legal
details, bank accounts and integrations. The existing `Organisation` model is
the event-scoped competitor club and cannot be reused as a tenant.

## Considered options

1. Extend `Organisation`. It is imported per event from IOF XML/ORIS; making it
   a tenant mixes imported data with access control.
2. A generic role/permission table edited at runtime. Flexible but untyped;
   mistakes become silent privilege escalation.
3. New `OrganizerOrganization` tenant plus typed, code-defined permission
   registry in `@repo/event-core`; memberships store roles only.

## Decision

Option 3.

- Personal workspace = events without `organizerOrganizationId`; organization
  workspace = events with it. Organization roles (`OWNER`, `ADMINISTRATOR`,
  `EVENT_MANAGER`, `FINANCE_MANAGER`, `MEMBER`) apply only to that
  organization's events.
- Event staff roles (11, incl. `OWNER`) live in `EventMember`/`EventMemberRole`.
  Permissions are derived in code (`EVENT_ROLE_PERMISSIONS`), default deny.
- An explicit `OWNER` membership is the only ownership source. `Event.authorId`
  (now `createdById`) is the historical creator and authorizes nothing; the
  legacy fallback was removed by [0034](0034-single-event-ownership-and-offline-fencing.md).
- `OWNER` is never assignable through role edits; ownership changes only via an
  audited transfer. Organizations keep at least one owner (row lock).
- Non-members get 404, members without a permission 403.
- Invitations store a SHA-256 hash of a random token; the token is shown once.
- ARES data is stored only after a server-side re-fetch on explicit
  confirmation. Integration credentials are references (`credentialRef`) to
  HashiCorp Vault, never values.
- Security-relevant changes write `AuditLog` rows (ids only, no personal data)
  in the same transaction.

## Consequences

- Positive: least-privilege staff access, shared code for server and offline
  clients, audit trail.
- Negative: two ownership sources during the transition (membership, legacy
  author); existing `ensureEventOwner*` checks were adapted to prefer
  membership.
- Follow-up: migrate remaining owner-only checks (53 call sites of
  `utils/authz.ts`) to `requireEventPermission` with specific permissions;
  organizer UI.
- GDPR: memberships and audit rows reference user ids; deleting a user must
  remove memberships (cascade) while audit rows keep only ids.
