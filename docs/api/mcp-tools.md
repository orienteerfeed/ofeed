# MCP tool catalog

Tools of the OFeed MCP connector (`POST /mcp`). This file is checked against
the tool registry (`apps/server/src/modules/mcp/tools`) by
`apps/server/src/modules/mcp/__tests__/mcp-tool-catalog.test.ts`: the table rows
must list every registered tool with its risk level, category, scopes, feature
flag and weight.

- Spec: [MCP integration](../specs/mcp-integration.md)
- Operations: [MCP connector](../ops/mcp.md)

## Risk levels

| Level | Meaning | Control |
| ----- | ------- | ------- |
| R0 | Public, published data | Scope + visibility policy |
| R1 | The user's own or staff-visible data | Scope + ownership or event permission |
| R2 | Reversible personal change | Scope + feature flag; fails closed without Redis |
| R3 | Organizer change | Preview, then apply with the same proposal and an unchanged `updatedAt` |
| R4 | Binding or financial operation | Proposal only; the user approves in OFeed at `/connect/approve/{id}` |
| R5 | Not exposed | Delete event, roles, admin, secrets, mark paid, result edits, generic SQL/HTTP |

Weight is the number of usage units charged for an executed call (see
[limits](../ops/mcp.md#limits)). A tool is listed to a client only when the
grant has all its scopes, its feature flag is on and it is enabled by an
administrator; every call is authorized again.

## Discovery

| Tool | Risk | Category | Scopes | Feature | Weight | Description |
| ---- | ---- | -------- | ------ | ------- | ------ | ----------- |
| `search_events` | R0 | read | `events:read` | – | 1 | Search published orienteering events by name, date range, country, sport, discipline or status (upcoming, live, recent, open_for_entries). Returns summaries with links; use get_event for details. |
| `get_event` | R0 | read | `events:read` | – | 1 | Event details: date, place, organizer, status, entry deadlines, classes summary and links. Unpublished events are only visible to their staff with the organizer:read permission. |
| `list_event_classes` | R0 | read | `events:read` | – | 1 | Classes (categories) of an event with course length, climb, controls, start mode, number of competitors and how results are presented. |
| `get_class_start_list` | R0 | read | `events:read` | – | 2 | Published start list of one class: start time, bib, name and club. Not available before the start list is published. |

## Results

| Tool | Risk | Category | Scopes | Feature | Weight | Description |
| ---- | ---- | -------- | ------ | ------- | ------ | ----------- |
| `get_class_results` | R0 | read | `results:read` | – | 2 | Results of one class. Respects how the organizer publishes the class: unordered classes have no ranks, and some hide times entirely. Times are in seconds. |
| `get_competitor_result` | R0 | read | `results:read` | – | 2 | Result of one competitor, with split times when the organizer has published them for the class. Times are seconds from the start. |

## Analytics

| Tool | Risk | Category | Scopes | Feature | Weight | Description |
| ---- | ---- | -------- | ------ | ------- | ------ | ----------- |
| `analyze_race_performance` | R0 | analytics | `analytics:read` | analytics | 5 | Leg-by-leg analysis of one competitor: leg ranks, time behind the best, estimated time losses, position progression and theoretical best time. Only for classes with published split times. Losses are estimates, not proven mistakes. |
| `compare_competitors` | R0 | analytics | `analytics:read` | analytics | 5 | Compares 2-10 competitors of the same class on the legs they all ran (forked courses are compared only on shared legs). Only for classes with published split times. |
| `compare_across_classes` | R0 | analytics | `analytics:read` | analytics | 5 | Compares a reference competitor with up to 7 competitors of any class of the same event on the course legs they really share. Only for classes with published split times. Totals cover shared legs only and are not results. |
| `compare_split_times` | R0 | analytics | `analytics:read` | analytics | 4 | Per-leg overview of a class: best and median leg time, number of classified times and the fastest competitor on each leg. Only for classes with published split times. |
| `get_class_statistics` | R0 | analytics | `results:read` | – | 2 | Starters, finishers and status counts of a class; winning, median and mean time when the class publishes times. |

## Personal

| Tool | Risk | Category | Scopes | Feature | Weight | Description |
| ---- | ---- | -------- | ------ | ------- | ------ | ----------- |
| `get_my_profile` | R1 | read | `profile:read` | – | 1 | Name, club and saved SI/timing cards of the signed-in OFeed user. |
| `get_my_upcoming_events` | R1 | read | `personal:read` | – | 1 | Upcoming published events the user has an active entry order for. |
| `get_my_favorites` | R1 | read | `personal:read` | – | 1 | Athletes the user follows across events, and favorite competitors in one event when eventId is given. |
| `add_favorite_competitor` | R2 | write | `personal:write` | personalWrites | 2 | Follow a competitor in an event (notifications about their start and result). Reversible. |
| `remove_favorite_competitor` | R2 | write | `personal:write` | personalWrites | 2 | Stop following a competitor in an event. |

## Registration

| Tool | Risk | Category | Scopes | Feature | Weight | Description |
| ---- | ---- | -------- | ------ | ------- | ------ | ----------- |
| `get_event_entry_options` | R0 | read | `events:read` | – | 2 | Everything needed before registering: entry window, late-entry surcharge, classes with fees, age limits, capacity and free places, start-time selection, card rental and payment methods. |
| `get_available_start_slots` | R0 | read | `events:read` | – | 2 | Free start times of a class that lets entrants choose a start time. Slots are not reserved until the entry is approved. |
| `create_entry_draft` | R2 | write | `entries:write` | registration | 3 | Creates a server-side entry draft (up to 10 competitors) and returns its validation and price. A draft reserves nothing. Contact details default to the signed-in user. Each item needs a registration number or birth year, and an SI card number or cardRental=true. |
| `update_entry_draft` | R2 | write | `entries:write` | registration | 3 | Replaces the content of an entry draft. Pass the version you last read; a stale version is rejected. |
| `preview_entry_order` | R1 | read | `entries:read` | – | 3 | Validates an entry draft against the current entry rules and returns the exact price breakdown (fees, late-entry surcharge, card rental, discount, total). Also use it as the entry price check. |
| `submit_entry_order` | R4 | write | `entries:write` | registration | 10 | Prepares a binding entry order from a valid draft. Nothing is ordered yet: give the user the confirmationUrl, where they review the entry and price and approve it in OFeed. Then poll get_operation_status. |
| `get_operation_status` | R1 | read | `entries:read` | – | 1 | Status of an operation waiting for the user approval: PENDING, EXECUTED, REJECTED, EXPIRED, INVALIDATED or FAILED. |
| `get_my_entries` | R1 | read | `entries:read` | – | 1 | Entry orders the user created in OFeed, newest first. |
| `get_my_entry_detail` | R1 | read | `entries:read` | – | 2 | One entry order of the user: competitors, classes, start times, status, payment status and, with the payments:read permission, payment instructions. |
| `request_entry_cancellation` | R4 | write | `entries:cancel` | registration | 5 | Prepares the cancellation of one of the user's entry orders. Nothing changes until the user approves it via the confirmationUrl in OFeed. Refunds are not automatic and follow the organizer's conditions. |

## Organizer

| Tool | Risk | Category | Scopes | Feature | Weight | Description |
| ---- | ---- | -------- | ------ | ------- | ------ | ----------- |
| `list_my_events` | R1 | read | `organizer:read` | – | 1 | Events where the user is a team member, including unpublished ones. |
| `get_event_configuration` | R1 | read | `organizer:read` | – | 2 | Configuration of an event the user manages: publication, entry window, timing, split publication, start mode, payments readiness and class count. |
| `get_event_readiness` | R1 | read | `organizer:read` | – | 4 | Preparation checklist of an event the user manages: setup tasks, their progress and recommended deadlines, and key milestones. |
| `get_event_publication_status` | R1 | read | `organizer:read` | – | 2 | What the public can see of an event the user manages: event, start list revisions, results and split publication per class. |
| `preview_event_update` | R3 | read | `organizer:read`, `events:write` | organizerWrites | 3 | Shows exactly what would change for descriptive event fields (name, organizer, location, coordinates) and returns a previewId valid for 15 minutes. Nothing changes until apply_event_update. Show the diff to the user first. |
| `apply_event_update` | R3 | write | `organizer:read`, `events:write` | organizerWrites | 5 | Applies a change previewed with preview_event_update by the same connection. Rejected when the event changed since the preview or the preview expired. |

## Errors

Tool errors are returned as MCP tool results with `isError: true` and a JSON
body `{ "error": { "code", "message", ... } }`. Codes: `NOT_FOUND` (also for
resources the user may not see), `NOT_PUBLISHED`, `FORBIDDEN` (with
`requiredScopes` and a reconnect hint), `INVALID_INPUT`, `CONFLICT`,
`RATE_LIMITED` / `QUOTA_EXCEEDED` (with `retryAfterSeconds`), `UNAVAILABLE`,
`TIMEOUT`, `RESULT_TOO_LARGE` (narrow the request or use the cursor) and
`INTERNAL`. Transport-level throttling answers HTTP 429 with `Retry-After`.
