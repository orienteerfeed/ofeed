# 0018: Feedback delivery via Discord webhook, Turnstile and GitHub-milestone roadmap

- Status: proposed
- Date: 2026-12-05
- Deciders: pending
- Issue / spec: [#713](https://github.com/orienteerfeed/ofeed/issues/713),
  [Feedback and public roadmap](../../specs/feedback-and-roadmap.md)

## Context

Visitors need to report bugs and contact the team from the app, anonymously and
with attachments, and see what is being built. The team already uses Discord and
GitHub and has no support tooling. The maintainers answer by e-mail.

## Considered options

Delivery of reports:

1. Discord incoming webhook, no database. Cheapest; one-way; the webhook URL is
   a secret; data leaves the EU; no history or status on our side.
2. Store reports in the database and review them in an admin zone, with a
   Discord notification only. Reply flow and retention under our control; more
   code, schema, admin UI and GDPR surface (we become the long-term store).
3. Discord bot with threads for two-way replies. Needs a hosted bot, tokens and
   a message-content intent; most moving parts.

Spam protection: Cloudflare Turnstile (chosen by the maintainers; no image
puzzles, free), versus reCAPTCHA (Google tracking) or a self-built proof of work.

Roadmap source: GitHub milestones (chosen), versus a hand-edited file or a
database table (stale, extra admin work).

## Decision

- Option 1: a Discord webhook behind `POST /rest/v1/feedback`; the reporter's
  e-mail is part of the message and replies are sent manually by e-mail. The
  server forwards attachments as a stream and stores nothing. If reply volume
  grows, move to option 2 (the REST contract stays the same).
- Turnstile token verified server-side with the secret from Vault, plus per-IP
  rate limiting.
- The endpoint is REST, not GraphQL: it is an anonymous public endpoint with
  multipart file upload, which fits the repository rule "REST for external/public
  integrations" and avoids GraphQL multipart handling.
- Roadmap: `GET /rest/v1/roadmap` maps GitHub milestones with a 15 minute
  in-memory cache and stale fallback. Milestones are named by theme because
  semantic-release decides version numbers.
- Screenshots are taken in the browser with `getDisplayMedia`, with burn-in
  cover tools, so sensitive regions never leave the device.

## Consequences

- Secrets `DISCORD_FEEDBACK_WEBHOOK_URL` and `TURNSTILE_SECRET_KEY` come from
  HashiCorp Vault; neither is logged or exposed to the client.
- Discord (US) and Cloudflare become processors; consent text, processor list
  and retention note are updated in `docs/security/data-protection.md`. Legal
  review of the transfer basis is the operator's open item.
- A failed Discord delivery cannot be retried later (no queue); the user is told
  and keeps the form content.
- Retention depends on manual deletion in the Discord channel.
- Discord limits (embed size, files per message, upload size) are external and
  can change; implementation must read the current Discord docs and handle
  rejections (502).
- GitHub unauthenticated API is rate limited; the cache keeps usage far below it.
