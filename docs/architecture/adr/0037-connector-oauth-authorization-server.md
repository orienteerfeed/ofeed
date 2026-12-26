# 0035: Delegated OAuth authorization server for connectors

- Status: proposed
- Date: 2026-12-19
- Deciders: pending
- Issue / spec: [MCP integration](../../specs/mcp-integration.md) (issue pending)

## Context

MCP clients authenticate users with OAuth 2.1 and discover the authorization
server through protected resource metadata. OFeed has first-party ES256 access
tokens (`aud: ofeed-user`), device sessions, and an `OAuthClient` table for
`client_credentials` that stores plaintext tokens and supports neither PKCE nor
resource indicators.

## Considered options

1. Extend the existing `client_credentials` server (`@node-oauth/oauth2-server`).
2. A dedicated authorization server module for connectors.
3. An external identity provider.

## Decision

- Option 2: `apps/server/src/modules/connector-oauth`.
- Authorization code with PKCE S256 only; public clients
  (`token_endpoint_auth_method: none`). RFC 8414 metadata at
  `/.well-known/oauth-authorization-server`, RFC 9728 metadata at
  `/.well-known/oauth-protected-resource[/mcp]`, RFC 8707 `resource` required
  and equal to `MCP_RESOURCE_URL`, RFC 9207 `iss` in responses, RFC 7009
  revocation, RFC 7591 registration (public clients only) and Client ID Metadata
  Documents fetched with SSRF protection (https, public addresses after DNS
  resolution including IPv4-mapped IPv6, no redirects, 5 KiB, 3 s).
- Consent is a page of the SPA (`/connect/consent`); the decision is a GraphQL
  mutation authenticated by the user's own session, which returns the only URL
  the page navigates to (a registered redirect URI).
- Access tokens are ES256 `at+jwt` (RFC 9068) signed with the existing Vault key
  bundle, `aud` = the MCP resource, `token_use` distinct from first-party tokens,
  10 minutes. REST and GraphQL reject them; `/mcp` rejects first-party tokens.
- Refresh tokens are opaque, stored as SHA-256 hashes, rotated on use, 30 days.
  Reuse of a consumed refresh token or authorization code revokes the grant.
- Each request re-checks grant, client, user and MCP suspension (cache at most
  15 s per replica, invalidated over Redis pub/sub `ofeed:mcp:config`).
- A delegated principal never inherits platform `ADMIN`; event permissions are
  resolved as for a normal user, intersected with granted scopes.

## Consequences

- The existing `client_credentials` server is unchanged.
- Unverified (DCR/CIMD) clients are labelled as such on the consent page; there
  is no verification process yet (backlog).
- Token issuance needs Redis for rate limiting and fails closed (503) without it.
