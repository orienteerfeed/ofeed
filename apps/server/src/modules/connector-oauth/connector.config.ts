import env from '../../config/env.js';

export const CONNECTOR_ACCESS_TTL_SECONDS = 600;
export const CONNECTOR_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const CONNECTOR_AUTH_REQUEST_TTL_MS = 10 * 60 * 1000;
export const CONNECTOR_CODE_TTL_MS = 60 * 1000;
export const CONNECTOR_PROPOSAL_TTL_MS = 15 * 60 * 1000;

const trimSlash = (value: string) => value.replace(/\/+$/, '');

export interface ConnectorUrls {
  issuer: string;
  resource: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
  revocationEndpoint: string;
  resourceMetadataUrl: string;
  authorizationServerMetadataUrl: string;
  consentPageUrl: string;
  approvalPageUrl: (proposalId: string) => string;
  connectionsPageUrl: string;
}

/** Resource metadata lives at /.well-known/oauth-protected-resource + resource path (RFC 9728 §3.1). */
export function protectedResourceMetadataPath(resource: string): string {
  const path = new URL(resource).pathname.replace(/\/+$/, '');
  return `/.well-known/oauth-protected-resource${path === '/' ? '' : path}`;
}

export function connectorUrls(): ConnectorUrls {
  const issuer = trimSlash(env.OAUTH_ISSUER);
  const resource = env.MCP_RESOURCE_URL;
  const resourceOrigin = new URL(resource).origin;
  const app = trimSlash(env.CLIENT_APP_URL);
  return {
    issuer,
    resource,
    authorizationEndpoint: `${issuer}/oauth/authorize`,
    tokenEndpoint: `${issuer}/oauth/token`,
    registrationEndpoint: `${issuer}/oauth/register`,
    revocationEndpoint: `${issuer}/oauth/revoke`,
    resourceMetadataUrl: `${resourceOrigin}${protectedResourceMetadataPath(resource)}`,
    authorizationServerMetadataUrl: `${issuer}/.well-known/oauth-authorization-server`,
    consentPageUrl: `${app}/connect/consent`,
    approvalPageUrl: (proposalId) => `${app}/connect/approve/${encodeURIComponent(proposalId)}`,
    connectionsPageUrl: `${app}/profile/connections`,
  };
}

/** Exact match after normalizing a trailing slash; RFC 8707 resource indicator check. */
export function isConfiguredResource(value: string | null | undefined): boolean {
  if (!value) return false;
  return trimSlash(value) === trimSlash(env.MCP_RESOURCE_URL);
}
