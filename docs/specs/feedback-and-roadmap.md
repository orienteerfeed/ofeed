# Feedback and public roadmap

Status: in implementation (legal basis for the transfer to the United States confirmed by the operator on 2026-12-05). Issue: [#713](https://github.com/orienteerfeed/ofeed/issues/713). Decision: [ADR 0018](../architecture/adr/0018-feedback-via-discord-webhook.md). Design: `docs/design/ofeed.pen` (Split · Screens: Roadmap, Report, Report dialog, Report sheet, Sent). Depends on the rebranding ([#705](https://github.com/orienteerfeed/ofeed/issues/705)).

## Goal

Visitors see what is being built and can report a bug, suggest a feature or contact the team from the app, with attachments and a screenshot, without an account.

## Roadmap

- Page `/roadmap`, public, localized chrome; milestone titles and descriptions come from GitHub as written (English or Czech, not translated).
- Source: GitHub milestones of `orienteerfeed/ofeed` via `GET /rest/v1/roadmap`. The server fetches `GET /repos/{owner}/{repo}/milestones?state=all` and caches the mapped result for 15 minutes in memory; on upstream failure it serves the last cached copy (stale) or an empty list with `stale: true`. Verify field names (`title`, `description`, `state`, `due_on`, `open_issues`, `closed_issues`, `html_url`) against the GitHub REST docs before implementation.
- Columns: **Right now** = open milestones with a due date, nearest first; **Up next** = open milestones without a due date; **Recently done** = milestones closed within 90 days. Progress = `closed / (open + closed)`.
- Milestones are named by theme, not by version: the version number is decided by semantic-release from commit messages.
- Unauthenticated GitHub API allows 60 requests per hour per IP; one server instance with a 15 minute cache needs about 4. A read-only token, if ever needed, comes from Vault.

## Feedback form

Route `/report` (page) and a dialog/sheet opened from the footer, user menu and 404/error pages with a fixed screen label.

Fields: type (`bug` | `feature` | `contact`), title (3-120), message (10-4000), attachments, screenshot, optional technical data (checkbox, default off), e-mail (required, because replies go by e-mail; prefilled for signed-in users), consent checkbox (required), Turnstile token.

Signed-in users: the user id is **not** sent. Only the e-mail field, which they may edit.

### Attachments and screenshot

- Max 5 files, 8 MiB each and 20 MiB in total (Discord rejects a request above 25 MiB; its default per-file limit is 20 MiB, verified in the Discord docs on 2026-12-05). Allowed: PNG, JPEG, WebP, GIF, PDF, plain text/log (`.txt`, `.log`). Rejected: SVG, HTML, archives, executables, office macros.
- Server validates by magic bytes, not by the client MIME type or extension; filename is sanitized (basename only, no path separators or control characters, max 100 chars, extension from the detected type).
- Memory only: files are never written to our disk or database. Implementation note: the per-route body limit (total 20 MiB + 256 KiB for fields, applied in `feedback.routes.ts`; the global default limit is skipped for this path) buffers the request in memory, so each in-flight request holds up to about 21 MiB; true stream-through would need a streaming multipart parser (e.g. busboy), which is not a dependency today.
- Screenshot: the client captures with `getDisplayMedia` (the user picks the tab; nothing is captured silently), draws to a canvas, and offers **Cover** (opaque rectangles, burned into the pixels before upload) and **Highlight**. Where `getDisplayMedia` is unavailable (most mobile browsers) the button falls back to a file/camera picker. The screenshot is sent as a normal PNG attachment.

### Technical data (opt-in)

App version, an allowlisted screen label, never the visited URL or its parameters, user agent, locale, viewport size, theme. Never tokens, cookies, local storage, user id or request payloads.

## API

`POST /rest/v1/feedback`, `multipart/form-data`, public (REST because it is an anonymous public endpoint with file upload; see ADR). Response uses the existing REST envelope. Zod schema for the fields lives in `packages/shared` (`feedbackSubmissionSchema`) and is used by client and server; the form constraints above must match it.

| Status | Meaning |
| --- | --- |
| 201 | Delivered to Discord |
| 400 | Validation failed (field errors) |
| 403 | Turnstile verification failed |
| 413 | File or body too large |
| 415 | Disallowed file type |
| 429 | Rate limit |
| 502 | Discord unavailable; the client keeps the form content and offers retry |

Fields: `type`, `title`, `message`, `email`, `consent` (`true`), `technicalData` (JSON string, optional), `turnstileToken` (the widget default `cf-turnstile-response` is also accepted; max 2048 chars) and repeated `files`. Too many files, an oversize file or an oversize total answer 413; Turnstile unreachable answers 503 (`turnstile_unavailable`); a missing, rejected or over-long token answers 403. Error bodies use the legacy envelope (`message`, `error: true`, `code`, `errorCode`); success is `results: {}` with code 201. A 429 carries `Retry-After`.

Order: rate limit, Turnstile `siteverify` (server-side, with the visitor IP), schema validation, file sniffing, Discord delivery. No queue exists, so a failed delivery is reported to the user instead of silently dropped.

### Abuse controls

- Cloudflare Turnstile token verified on the server; the secret key is injected from Vault (`TURNSTILE_SECRET_KEY`), the site key is public (`VITE_TURNSTILE_SITE_KEY`).
- Per-IP limit: 5 submissions per hour, 20 per day (`FEEDBACK_RATE_LIMIT_HOURLY`, `FEEDBACK_RATE_LIMIT_DAILY`; in-memory sliding window per process, so with N replicas the effective limit is N times higher; client IP from `x-forwarded-for`, then `cf-connecting-ip`/`x-real-ip`, as in the global limiter, which presumes a trusted proxy); GET roadmap uses the general limit.
- `@everyone`/`@here`/role and user mentions are neutralised: the webhook payload sets `allowed_mentions: { parse: [] }`, and user text is placed in embed fields, not in `content`.
- Discord webhook URL is a secret (`DISCORD_FEEDBACK_WEBHOOK_URL`, Vault), never logged, never sent to the browser. If unset, the endpoint answers 503 and the form shows an unavailable state.

### Discord message

One embed: type (colour), title, message (truncated to Discord limits with "(truncated)"), reporter e-mail, opt-in screen label and app version, optional technical data, attachment count; files attached to the same message. Limits verified in the Discord docs on 2026-12-05: `content` 2000, up to 10 embeds, embed title 256, description 4096, up to 25 fields, field name 256 and value 1024, 6000 characters across one embed. The docs state no maximum attachment count per message; our cap of 5 stays below any plausible limit. Requests use `payload_json` plus `files[n]` and `allowed_mentions: { parse: [] }`.

Server env keys: `TURNSTILE_SECRET_KEY`, `DISCORD_FEEDBACK_WEBHOOK_URL` (must be an `https://discord.com/api/webhooks/...` URL), `FEEDBACK_RATE_LIMIT_HOURLY`, `FEEDBACK_RATE_LIMIT_DAILY`, `GITHUB_ROADMAP_OWNER`, `GITHUB_ROADMAP_REPO` (defaults `orienteerfeed`/`ofeed`), optional `GITHUB_ROADMAP_TOKEN` (Vault). The roadmap request sends `X-GitHub-Api-Version: 2022-11-28` (supported until 2028-03-10 per GitHub docs; `2026-03-10` also exists), honours `x-ratelimit-*` and `retry-after` (no refetch before reset) and returns `results.data` = `roadmapResponseSchema`.

## Replying

Replies are written manually by the team to the reporter's e-mail (the e-mail is in the Discord message). No ticket status, no history in the app.

## GDPR and retention

- Personal data: e-mail address, free text and attachments (may contain personal data of third parties; the cover tool helps), optional technical data, IP address (processed transiently for Turnstile and rate limiting, not stored in the message).
- Recipient/processor: Discord Inc. (United States); Cloudflare (Turnstile). Both go in the processor list and privacy text in `docs/security/data-protection.md`; legal review of transfer mechanism and a processing agreement is a **pending decision** for the operator.
- Basis: consent (explicit checkbox naming Discord) and legitimate interest to answer the request. The form works without the technical data.
- Retention: we do not store reports. Messages live in the Discord channel until deleted; set a manual retention (delete after 12 months or when resolved) and restrict the channel to maintainers. Deletion requests: find the message by e-mail in the channel and delete it.
- The server logs only: outcome, status codes, file count and sizes, never the e-mail, text or webhook URL.

## Edge cases

- Roadmap upstream down: stale cache, then empty state with a link to GitHub milestones.
- No milestones: empty state per column.
- Screenshot permission denied or unsupported: file picker fallback, form still works.
- One of several files rejected: nothing is sent; the user sees which file failed.
- Turnstile fails to load (blocker): the form explains that the check could not load and offers a mailto fallback without automatic diagnostics.
- Double submit: submit button disabled while pending.

## Tests

- shared: schema (bounds, e-mail, types, consent).
- server: file sniffing (renamed exe/svg, oversize, count), filename sanitization, Turnstile failure/success (mocked fetch), rate limit, mention neutralisation, Discord failure -> 502, webhook URL never in logs or responses, roadmap mapping and caching (stale on error), column assignment and progress.
- client (Vitest): form validation, attachment limits and errors, screenshot canvas tools, success and error states, roadmap columns and empty states.
- Playwright (mocked API): roadmap page at 1440 and 390 px; report form happy path with an attachment, validation errors, 429/502 messages, the sent state, dark theme.

## Rollout

Needs Vault entries (`TURNSTILE_SECRET_KEY`, `DISCORD_FEEDBACK_WEBHOOK_URL`) and the public `VITE_TURNSTILE_SITE_KEY`; add the variables to `turbo.json`, `.env.example` files and the Helm values/secret references. Create the GitHub milestones and assign issues. Add the Discord channel retention note to the operations docs.
