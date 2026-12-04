# GHCR image retention

Status: proposed for rollout; the scheduled workflow previews until explicitly
enabled on `main`.

## Policy

- Weekly on Sunday at 03:30 UTC, consider only prerelease Docker tags matching
  `X.Y.Z-rc.N`, older than 30 days, for OFEED server, client, board and ops.
- Stable tags and DEV tags are never candidates. Use the repository variable
  `OFEED_GHCR_KEEP_TAGS` to preserve comma-separated exact RC tags (no leading
  `v`) you still deploy or need for rollback. Pin any RC used by digest in an
  environment before enabling cleanup. Git tags and GitHub Releases are not
  deleted. Helm charts are outside this policy.
- Keep shared child manifests, attestations and arbitrary untagged digests.
  The pinned cleanup action follows manifest relationships. No moving
  `latest` tag is created; a stable version is retained for permanent pulls.
- DEV artifacts are deployed by digest from private GitOps. Do not delete them
  based on age or count alone. Before adding DEV cleanup, supply a read-only
  source of active and rollback digests, and skip deletion when it cannot be
  verified.

## Rollout and permissions

Run `Clean up GHCR images` on `main` with `apply` unchecked and inspect the
candidate summary. Set `OFEED_GHCR_CLEANUP_ENABLED=true` only after review.
Manual runs default to preview; schedule or an explicit manual `apply`
deletes eligible RCs only when enabled. The repository token needs
`packages: write` and package Admin access. Disable the variable to stop
deletion. No production images should be deleted as part of testing.

GitHub currently does not charge for public GHCR storage/bandwidth; Actions
artifacts and caches are distinct. Standard hosted public runners are free.
See [GitHub Packages billing](https://docs.github.com/en/billing/concepts/product-billing/github-packages)
and [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
