import { config } from '@/config';

const apiPrefix = '/rest/v1' as const;

// Type for query parameters
type QueryParams = Record<string, string | number | boolean | undefined | null>;

// Helper to build query strings safely
export function qs(params?: QueryParams): string {
  if (!params) return '';

  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    searchParams.append(key, String(value));
  }

  const queryString = searchParams.toString();
  return queryString ? `?${queryString}` : '';
}

// Pagination and search parameters
interface PaginationParams extends QueryParams {
  page?: number;
  limit?: number;
  q?: string;
}

// Strongly-typed route builders
export const ENDPOINTS = {
  entrySettlement: (eventId: string, entryId: string, access?: string) =>
    `${apiPrefix}/events/${encodeURIComponent(eventId)}/entries/${encodeURIComponent(entryId)}/settlement.pdf${qs({ access })}`,

  iofExport: (
    eventId: string,
    document: 'start-list' | 'result-list' | 'course-data' | 'entry-list'
  ) =>
    `${apiPrefix}/events/${encodeURIComponent(eventId)}/exports/iof/${document}.xml`,
  // Public feedback and roadmap (anonymous, no auth header)
  feedback: (): string => `${apiPrefix}/feedback`,
  roadmap: (): string => `${apiPrefix}/roadmap`,

  // Auth endpoints
  signIn: (): string => `${apiPrefix}/auth/signin`,
  signUp: (): string => `${apiPrefix}/auth/signup`,
  fetchOAuth2Credentials: (): string => `${apiPrefix}/auth/oauth2-credentials`,
  generateOAuth2Credentials: (): string =>
    `${apiPrefix}/auth/generate-oauth2-credentials`,
  revokeOAuth2Credentials: (): string =>
    `${apiPrefix}/auth/revoke-oauth2-credentials`,
  ssoProviders: (): string => `${apiPrefix}/auth/sso/providers`,
  ssoIdentities: (): string => `${apiPrefix}/auth/sso/identities`,
  ssoStart: (provider: string, params: QueryParams): string =>
    `${apiPrefix}/auth/sso/${encodeURIComponent(provider)}/start${qs(params)}`,
  ssoUnlink: (provider: string): string =>
    `${apiPrefix}/auth/sso/${encodeURIComponent(provider)}/link`,

  // My events endpoints
  myEvents: (params?: PaginationParams): string =>
    `${apiPrefix}/my-events${qs(params)}`,

  // Admin endpoints
  adminDashboard: (): string => `${apiPrefix}/admin/dashboard`,
  adminUsers: (params?: PaginationParams): string =>
    `${apiPrefix}/admin/users${qs(params)}`,
  adminUser: (userId: string | number): string =>
    `${apiPrefix}/admin/users/${userId}`,
  adminUserRequestEmailVerification: (userId: string | number): string =>
    `${apiPrefix}/admin/users/${userId}/request-email-verification`,
  adminEvents: (params?: PaginationParams): string =>
    `${apiPrefix}/admin/events${qs(params)}`,
  adminSystemMessages: (): string => `${apiPrefix}/admin/system-messages`,
  adminMcpOverview: (days = 30): string =>
    `${apiPrefix}/admin/mcp/overview?days=${days}`,
  adminMcpUsers: (params?: QueryParams): string =>
    `${apiPrefix}/admin/mcp/users${qs(params)}`,
  adminMcpUser: (userId: number): string =>
    `${apiPrefix}/admin/mcp/users/${userId}`,
  adminMcpUserRevokeGrants: (userId: number): string =>
    `${apiPrefix}/admin/mcp/users/${userId}/revoke-grants`,
  adminMcpGrantRevoke: (grantId: string): string =>
    `${apiPrefix}/admin/mcp/grants/${encodeURIComponent(grantId)}/revoke`,
  adminMcpClients: (): string => `${apiPrefix}/admin/mcp/clients`,
  adminMcpClient: (clientRowId: string): string =>
    `${apiPrefix}/admin/mcp/clients/${encodeURIComponent(clientRowId)}`,
  adminMcpTools: (): string => `${apiPrefix}/admin/mcp/tools`,
  adminMcpTool: (toolName: string): string =>
    `${apiPrefix}/admin/mcp/tools/${encodeURIComponent(toolName)}`,
  adminMcpSettings: (): string => `${apiPrefix}/admin/mcp/settings`,
  adminSystemMessage: (messageId: string | number): string =>
    `${apiPrefix}/admin/system-messages/${messageId}`,
  adminCzechRankingOverview: (): string => `${apiPrefix}/admin/ranking/czech`,
  adminCzechRankingSnapshots: (params?: QueryParams): string =>
    `${apiPrefix}/admin/ranking/czech/snapshots${qs(params)}`,
  adminCzechRankingEventResults: (params?: QueryParams): string =>
    `${apiPrefix}/admin/ranking/czech/event-results${qs(params)}`,
  adminCzechRankingOrisSync: (): string =>
    `${apiPrefix}/admin/ranking/czech/oris-sync`,
  adminRegistrationSyncStatus: (): string =>
    `${apiPrefix}/admin/registrations/sync-status`,
  adminRegistrations: (params?: PaginationParams): string =>
    `${apiPrefix}/admin/registrations${qs(params)}`,
  adminRegistrationClubs: (params?: PaginationParams): string =>
    `${apiPrefix}/admin/registrations/clubs${qs(params)}`,
  adminRegistrationOrisSync: (): string =>
    `${apiPrefix}/admin/registrations/oris-sync`,

  // Event endpoints
  events: (params?: PaginationParams): string =>
    `${apiPrefix}/events${qs(params)}`,
  eventDetail: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}`,
  eventSlugAvailability: (params?: QueryParams): string =>
    `${apiPrefix}/events/slug-availability${qs(params)}`,
  updateEventSlug: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/slug`,
  generateEventPassword: (): string => `${apiPrefix}/events/generate-password`,
  revokeEventPassword: (): string => `${apiPrefix}/events/revoke-password`,
  searchExternalEvents: (): string => `${apiPrefix}/events/import/search`,
  importEventPreview: (): string => `${apiPrefix}/events/import/preview`,
  syncOfficialResults: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/import/sync-official-results`,
  deleteEventCompetitors: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/competitors`,
  deleteEventData: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/delete-data`,
  deleteEvent: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}`,
  uploadEventImage: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/image`,
  deleteEventImage: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/image`,
  eventRentalCardsImport: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/rental-cards/import`,
  eventEntryAvailability: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/entry-availability`,
  eventEntryStats: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/entry-stats`,
  eventEntryPaymentMethods: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/entry-payment-methods`,
  eventEntries: (eventId: string | number): string =>
    `${apiPrefix}/events/${eventId}/entries`,
  eventPaymentInsights: (eventId: string): string =>
    `${apiPrefix}/events/${eventId}/insights/payments`,
  eventPayments: (eventId: string | number, params?: QueryParams): string =>
    `${apiPrefix}/events/${eventId}/payments${qs(params)}`,
  entryPayments: (eventId: string | number, entryId: string): string =>
    `${apiPrefix}/events/${eventId}/entries/${entryId}/payments`,
  eventChangelog: (eventId: string | number, params?: QueryParams): string =>
    `${apiPrefix}/events/${eventId}/changelog${qs(params)}`,
  markChangelogProcessed: (
    eventId: string | number,
    protocolId: number
  ): string =>
    `${apiPrefix}/events/${eventId}/changelog/${protocolId}/processed`,
  registrationLookup: (params?: QueryParams): string =>
    `${apiPrefix}/registration/lookup${qs(params)}`,
  registrationClubs: (params?: QueryParams): string =>
    `${apiPrefix}/registration/clubs${qs(params)}`,
  mapTile: (
    mapset: string,
    tileSize: string,
    z: string | number,
    x: string | number,
    y: string | number,
    params?: QueryParams
  ): string =>
    `${apiPrefix}/maps/tiles/raster/${mapset}/${tileSize}/${z}/${x}/${y}${qs(params)}`,
  mapTileSession: (): string => `${apiPrefix}/maps/tiles/session`,
  uploadIofXml: (): string => `${apiPrefix}/upload/iof`,

  // Offline operations (ADR 0020)
  operationCommands: (eventId: string): string =>
    `${apiPrefix}/operations/events/${encodeURIComponent(eventId)}/commands`,
  operationChanges: (
    eventId: string,
    params: { after: number; limit: number; dataEpoch?: number }
  ): string =>
    `${apiPrefix}/operations/events/${encodeURIComponent(eventId)}/changes${qs(params)}`,
  eventReadouts: (
    eventId: string,
    params?: { status?: string; limit?: number }
  ): string =>
    `${apiPrefix}/operations/events/${encodeURIComponent(eventId)}/readouts${qs(params)}`,
  readoutReceipt: (eventId: string, readoutId: string): string =>
    `${apiPrefix}/operations/events/${encodeURIComponent(eventId)}/readouts/${encodeURIComponent(readoutId)}/receipt`,
  cashdeskSessions: (eventId: string): string =>
    `${apiPrefix}/operations/events/${encodeURIComponent(eventId)}/cashdesk-sessions`,
  officeSearch: (
    eventId: string,
    params: { q: string; limit?: number }
  ): string =>
    `${apiPrefix}/operations/events/${encodeURIComponent(eventId)}/office/search${qs(params)}`,
  externalSyncPreview: (eventId: string): string =>
    `${apiPrefix}/external-sync/events/${encodeURIComponent(eventId)}/preview`,
  externalSyncApply: (eventId: string): string =>
    `${apiPrefix}/external-sync/events/${encodeURIComponent(eventId)}/apply`,
  externalSyncRuns: (eventId: string): string =>
    `${apiPrefix}/external-sync/events/${encodeURIComponent(eventId)}/runs`,
} as const;

export type EndpointKey = keyof typeof ENDPOINTS;

// Type for endpoint function parameters
export type EndpointParams<K extends EndpointKey> = Parameters<
  (typeof ENDPOINTS)[K]
>;

/** Build absolute URL using configured API base */
export function apiUrl<K extends EndpointKey>(
  key: K,
  ...args: EndpointParams<K>
): string {
  const endpointFn = ENDPOINTS[key] as (...args: unknown[]) => string;
  const relativePath = endpointFn(...args);

  // Remove trailing slashes from base URL and combine with path
  const baseUrl = config.BASE_API_URL?.replace(/\/+$/, '') || '';
  return `${baseUrl}${relativePath}`;
}

// Export endpoints as default
export default ENDPOINTS;
