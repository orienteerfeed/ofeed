import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import env from '../../config/env.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { ConnectorClient, Prisma } from '../../generated/prisma/client.js';
import { CimdFetchError, assertCimdUrl, fetchClientMetadataDocument } from './cimd.fetcher.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

export class ConnectorClientError extends Error {
  constructor(
    readonly code:
      'invalid_client' | 'invalid_client_metadata' | 'invalid_redirect_uri' | 'unauthorized_client',
    message: string,
  ) {
    super(message);
    this.name = 'ConnectorClientError';
  }
}

const FORBIDDEN_SCHEMES = new Set([
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
  'blob:',
  'about:',
  'ftp:',
  'ws:',
  'wss:',
]);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** https, http on loopback only (RFC 8252 §7.3), or a private-use scheme for native apps (§7.1). */
export function isAcceptableRedirectUri(raw: string): boolean {
  if (raw.length > 1024) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') return LOOPBACK_HOSTS.has(url.hostname);
  if (FORBIDDEN_SCHEMES.has(url.protocol)) return false;
  // Private-use schemes should be reverse-DNS style (contain a dot) or well-known editor schemes.
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol);
}

/** Exact match; loopback http redirects may use any port (RFC 8252 §7.3). */
export function matchRedirectUri(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  let target: URL;
  try {
    target = new URL(requested);
  } catch {
    return false;
  }
  if (target.protocol !== 'http:' || !LOOPBACK_HOSTS.has(target.hostname)) return false;
  return registered.some((entry) => {
    try {
      const url = new URL(entry);
      return (
        url.protocol === 'http:' &&
        url.hostname === target.hostname &&
        url.pathname === target.pathname &&
        url.search === target.search
      );
    } catch {
      return false;
    }
  });
}

const optionalHttpsUrl = z
  .string()
  .max(512)
  .refine((value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  })
  .optional();

/** RFC 7591 subset shared by DCR requests and CIMD documents. Public clients only. */
export const clientMetadataSchema = z.object({
  redirect_uris: z
    .array(z.string().refine(isAcceptableRedirectUri, 'Unsupported redirect URI'))
    .min(1)
    .max(10),
  client_name: z.string().trim().min(1).max(100).optional(),
  client_uri: optionalHttpsUrl,
  logo_uri: optionalHttpsUrl,
  token_endpoint_auth_method: z.literal('none').optional(),
  grant_types: z
    .array(z.enum(['authorization_code', 'refresh_token']))
    .max(2)
    .optional(),
  response_types: z.array(z.literal('code')).max(1).optional(),
  software_id: z.string().max(191).optional(),
  software_version: z.string().max(64).optional(),
  scope: z.string().max(1024).optional(),
});

export type ClientMetadata = z.infer<typeof clientMetadataSchema>;

export const redirectUrisOf = (client: Pick<ConnectorClient, 'redirectUris'>): string[] =>
  Array.isArray(client.redirectUris)
    ? client.redirectUris.filter((value): value is string => typeof value === 'string')
    : [];

const CIMD_REFRESH_MS = 60 * 60 * 1000;
const CIMD_STALE_MAX_MS = 24 * 60 * 60 * 1000;

export const isCimdClientId = (clientId: string) => clientId.startsWith('https://');

export interface ResolveClientDeps {
  fetchDocument?: (url: string) => Promise<unknown>;
  now?: () => Date;
}

/**
 * Resolves a client for /oauth/authorize and /oauth/token. CIMD documents are
 * cached in ConnectorClient and refreshed hourly; a client disabled by an
 * administrator stays disabled even if its document changes.
 */
export async function resolveConnectorClient(
  db: Db,
  clientId: string,
  deps: ResolveClientDeps = {},
): Promise<ConnectorClient> {
  if (!clientId || clientId.length > 512) {
    throw new ConnectorClientError('invalid_client', 'Unknown client');
  }
  const now = deps.now?.() ?? new Date();
  const existing = await db.connectorClient.findUnique({ where: { clientId } });

  if (!isCimdClientId(clientId)) {
    if (!existing || existing.registrationType === 'CIMD') {
      throw new ConnectorClientError('invalid_client', 'Unknown client');
    }
    if (existing.registrationType === 'DCR' && !env.MCP_FEATURE_DCR) {
      throw new ConnectorClientError('unauthorized_client', 'Dynamic registration is disabled');
    }
    return existing;
  }

  if (!env.MCP_FEATURE_CIMD) {
    throw new ConnectorClientError('unauthorized_client', 'Client metadata documents are disabled');
  }
  try {
    assertCimdUrl(clientId);
  } catch {
    throw new ConnectorClientError('invalid_client', 'Invalid client_id URL');
  }
  if (
    existing?.metadataFetchedAt &&
    now.getTime() - existing.metadataFetchedAt.getTime() < CIMD_REFRESH_MS
  ) {
    return existing;
  }

  let document: unknown;
  try {
    document = await (deps.fetchDocument ?? fetchClientMetadataDocument)(clientId);
  } catch (error) {
    if (
      existing?.metadataFetchedAt &&
      now.getTime() - existing.metadataFetchedAt.getTime() < CIMD_STALE_MAX_MS
    ) {
      return existing;
    }
    throw new ConnectorClientError(
      'invalid_client',
      error instanceof CimdFetchError ? error.message : 'Client metadata document unavailable',
    );
  }

  const parsed = clientMetadataSchema.extend({ client_id: z.string() }).safeParse(document);
  if (!parsed.success || parsed.data.client_id !== clientId) {
    throw new ConnectorClientError('invalid_client_metadata', 'Invalid client metadata document');
  }
  const metadata = parsed.data;
  const data = {
    name: metadata.client_name ?? new URL(clientId).hostname,
    clientUri: metadata.client_uri ?? null,
    logoUri: metadata.logo_uri ?? null,
    redirectUris: metadata.redirect_uris,
    softwareId: metadata.software_id ?? null,
    metadataFetchedAt: now,
  };
  return db.connectorClient.upsert({
    where: { clientId },
    create: { clientId, registrationType: 'CIMD', ...data },
    update: data,
  });
}

/** RFC 7591 dynamic registration of a public client. */
export async function registerDynamicClient(db: Db, body: unknown) {
  if (!env.MCP_FEATURE_DCR) {
    throw new ConnectorClientError('unauthorized_client', 'Dynamic registration is disabled');
  }
  const parsed = clientMetadataSchema.safeParse(body);
  if (!parsed.success) {
    const redirectIssue = parsed.error.issues.some((issue) => issue.path[0] === 'redirect_uris');
    throw new ConnectorClientError(
      redirectIssue ? 'invalid_redirect_uri' : 'invalid_client_metadata',
      redirectIssue ? 'Unsupported redirect URI' : 'Invalid client metadata',
    );
  }
  const metadata = parsed.data;
  const clientId = `ofc_${randomBytes(18).toString('base64url')}`;
  const client = await db.connectorClient.create({
    data: {
      clientId,
      registrationType: 'DCR',
      name: metadata.client_name ?? 'Unnamed application',
      clientUri: metadata.client_uri ?? null,
      logoUri: metadata.logo_uri ?? null,
      redirectUris: metadata.redirect_uris,
      softwareId: metadata.software_id ?? null,
    },
  });
  return {
    client_id: client.clientId,
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    client_name: client.name,
    redirect_uris: metadata.redirect_uris,
    token_endpoint_auth_method: 'none' as const,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    ...(client.clientUri ? { client_uri: client.clientUri } : {}),
    ...(client.logoUri ? { logo_uri: client.logoUri } : {}),
  };
}
