# API contract sources

OFeed uses code-owned contracts. This directory is an entry point to those
sources; it deliberately does not maintain a second handwritten OpenAPI schema.

| Surface                   | Authoritative source                                                                                                                                                       | Published / validation surface                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| REST                      | [OpenAPI configuration](../../apps/server/src/config/openapi.ts), [path registry](../../apps/server/src/config/openapi.paths.ts), feature `*.openapi.ts` and input schemas | Running API `/doc` (JSON), `/reference` (interactive reference)                                       |
| Shared payload validation | [packages/shared/src](../../packages/shared/src/)                                                                                                                          | Exported Zod schemas and inferred TypeScript types                                                    |
| GraphQL                   | [schema composition](../../apps/server/src/graphql/schema.ts), feature `*.graphql.ts` / `*.graphql-types.ts`                                                               | `/graphql`; [schema snapshot tests](../../apps/server/src/graphql/__tests__/) detect contract changes |
| Persistence               | [Prisma schema](../../apps/server/prisma/schema.prisma)                                                                                                                    | Prisma migrations and generated clients; not a browser API                                            |

Local REST documentation is at `http://localhost:3001/doc` and
`http://localhost:3001/reference`. GraphQL input definitions are explicit Pothos
code, not automatically generated from shared Zod schemas.

## Updating a contract

1. Start from the feature spec and current service validation.
2. Update the owning Zod schema, REST documentation and/or Pothos definition.
3. Keep required fields, nullability, error codes and auth aligned with
   behavior.
4. Update relevant contract tests and intentional GraphQL snapshots; report
   breaking changes in the PR and changelog.
5. Rebuild `@repo/shared` after shared-contract changes and check consumers.

If a consumer needs `openapi.yaml` or an SDL export, define a reproducible
export and drift check before adding the generated artifact. Do not hand-edit
generated contracts or copy production data into examples.

See [entry integration](../entry-api-integration.md) and
[GraphQL architecture](../GRAPHQL_ARCHITECTURE.md).

The [personal notification inbox](../specs/user-notifications.md) uses
[shared notification contracts](../../packages/shared/src/notifications.ts) and
[feature GraphQL operations](../../apps/server/src/modules/notifications/notifications.graphql.ts).
All operations derive the recipient from the user JWT; event passwords cannot
access an inbox.

[Competitor favorites](../specs/competitor-favorites.md) add private selection
queries/mutations and a bounded event-scoped public competitor selection query.
Competitor notification kinds carry nullable `competitorId`, name, status,
result time and radio data; `entryId` is nullable for these messages. See the
[favorite GraphQL module](../../apps/server/src/modules/favorites/favorites.graphql.ts).

The [registration-follow extension](../specs/registration-follows.md) adds
`myAthleteFollows`, `setAthleteFollowPaused` and `removeAthleteFollow` for account
preferences. Identity combines normalized registration and its issuer; paused
preferences remain selected but do not receive new competitor messages.

## Entry settlements

Optional `payerDetails` on entry creation/update follows the shared billing-details
Zod contract. Owner/admin GraphQL operations `eventSettlementSettings` and
`updateEventSettlementSettings` configure event organizer details and enablement;
`entryOrderPayerUpdate` corrects payer details without repricing processed entries.
GET `/rest/v1/events/{eventId}/entries/{entryId}/settlement.pdf` returns a current
private PDF attachment for processed entries with settlement enabled. Authenticate
with an event owner/admin JWT or the existing entry-specific `access` token.
See [feature spec](../specs/entry-settlement-pdf.md) and code-owned OpenAPI.

Organizer ARES lookup uses owner/admin-protected `searchOrganizerAres(eventId, name)`
and `organizerAres(eventId, companyId)` GraphQL queries. Organizer output adds
optional `aresVerifiedAt` (server-generated on save after matching ARES); input
never accepts verification metadata. Club codes are removed from organizer contracts.


## Changelog acknowledgement

`PATCH /rest/v1/events/{eventId}/changelog/{protocolId}/processed` is the REST
counterpart of GraphQL `markChangelogProcessed`. Send
`{"processedByType":"INTEGRATION","processedBySource":"quickevent"}` to acknowledge
an entry. The state is returned in `results.data`; retries preserve the timestamp
and attribution. See `/reference` and the [feature spec](../specs/changelog-processing-rest.md).

- [MCP tool catalog](mcp-tools.md): tools of the AI connector at `POST /mcp`, checked against the registry by a test.
