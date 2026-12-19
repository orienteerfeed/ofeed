import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { signDelegatedPayload, verifyDelegatedSignature } from '../auth/access-token.js';
import { CONNECTOR_ACCESS_TTL_SECONDS, connectorUrls } from './connector.config.js';

const claimsSchema = z
  .object({
    iss: z.string(),
    aud: z.string(),
    sub: z.string().regex(/^[1-9][0-9]*$/),
    client_id: z.string().min(1).max(512),
    gid: z.string().min(1).max(64),
    scope: z.string().max(1024),
    jti: z.uuid(),
    iat: z.number().int().nonnegative(),
    exp: z.number().int().positive(),
    token_use: z.literal('mcp'),
  })
  .strict();

export type ConnectorAccessClaims = z.infer<typeof claimsSchema>;

export interface ConnectorTokenSubject {
  userId: number;
  clientId: string;
  grantId: string;
  scopes: readonly string[];
}

/** RFC 9068 access token for the MCP resource. Audience is the resource URL only. */
export function signConnectorAccessToken(subject: ConnectorTokenSubject, now = Date.now()): string {
  const { issuer, resource } = connectorUrls();
  const iat = Math.floor(now / 1000);
  return signDelegatedPayload({
    iss: issuer,
    aud: resource,
    sub: String(subject.userId),
    client_id: subject.clientId,
    gid: subject.grantId,
    scope: subject.scopes.join(' '),
    jti: randomUUID(),
    iat,
    exp: iat + CONNECTOR_ACCESS_TTL_SECONDS,
    token_use: 'mcp',
  });
}

/**
 * Verifies signature, issuer, audience and lifetime. Grant, user and client state
 * are checked separately on every request (principal.service).
 */
export function verifyConnectorAccessToken(token: string, now = Date.now()): ConnectorAccessClaims {
  const payload = verifyDelegatedSignature(token);
  const claims = claimsSchema.parse(payload);
  const { issuer, resource } = connectorUrls();
  const seconds = Math.floor(now / 1000);
  if (
    claims.iss !== issuer ||
    claims.aud !== resource ||
    claims.exp <= seconds ||
    claims.iat > seconds + 30 ||
    claims.exp - claims.iat !== CONNECTOR_ACCESS_TTL_SECONDS ||
    !Number.isSafeInteger(Number(claims.sub))
  ) {
    throw new Error('Invalid or expired connector token');
  }
  return claims;
}
