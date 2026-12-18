# REST acknowledgement of event changelog entries

Status: implemented. Issue: [#370](https://github.com/orienteerfeed/ofeed/issues/370).

## Goal and scope

Expose the same integration acknowledgement as GraphQL `markChangelogProcessed`
through the existing REST PATCH used by the event report. Do not add a competing
endpoint, require a database migration, or change the GraphQL contract.

## API and acceptance criteria

- `PATCH /rest/v1/events/{eventId}/changelog/{protocolId}/processed` accepts
  `{"processedByType":"INTEGRATION","processedBySource":"quickevent"}`.
  `processed` defaults to `true`. For `INTEGRATION` and `SYSTEM`, a non-blank
  source of at most 128 characters after trimming is required.
- The existing event owner, admin and event-scoped Basic authentication rules
  remain unchanged. The protocol is always scoped to the requested event.
- A successful response is HTTP 200 with the state in `results.data`.
  Retrying an acknowledgement does not change the stored timestamp or source.
  Concurrent acknowledgements do not overwrite the first successful write.
- The existing UI default (`USER`, `ofeed-ui`) and `processed: false`
  remain supported. Only entries processed as `USER` by `ofeed-ui` can be
  reverted. An attempt to revert an integration acknowledgement returns 409.
- Missing credentials, insufficient rights, and an unknown event/protocol
  return 401, 403, and 404 respectively. Malformed JSON or invalid fields return
  422 without changing state.
- Publish the typed request, response, auth and errors in `/doc`, which feeds
  the interactive `/reference`.

## Test plan

Exercise the mounted REST route for integration/system acknowledgement, repeat
and concurrent writes, wrong event, validation, and UI compatibility. Exercise
the shared service from GraphQL and verify the published OpenAPI operation.
