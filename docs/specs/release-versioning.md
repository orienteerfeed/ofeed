# Release versioning and publishing

## Intent

The public OFEED repository supports GitHub Free. Green CI on `main` publishes
a stable version when there is release intent; an operator can dispatch an RC
from a green `develop` commit. A release does not deploy production.

## Acceptance and rollout

- Conventional Commits determine major, minor or patch. A manual selection is
  explicit; legacy `Release-Type` markers and `release:major|minor|patch` PR
  labels are fallbacks when commits provide no release intent.
- Stable refs are `vX.Y.Z`; develop refs are `vX.Y.Z-rc.N`. Require an active
  immutable tag ruleset before release. Never change or delete a released tag.
- Each release builds the four application images for amd64/arm64 from the
  tagged source. The workflow invokes image publication directly, not via a
  push event that the built-in GitHub token cannot trigger.
- Stable releases open a changelog/version sync PR. Preserve curated entries
  and historical releases. An RC leaves Unreleased intact.
- Use only hosted standard runners and built-in credentials for tag/release
  and GHCR. Prepare tag protection before enabling release. See the [GHCR
  retention spec](ghcr-image-retention.md) for registry safety.

## Verification

Run the release unit tests, workflow lint, and test repository fixtures.
Do not publish test tags or delete registry content in the live repository.
