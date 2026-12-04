import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config', () => ({
  config: { BASE_API_URL: 'https://api.test///' },
}));

import ENDPOINTS_DEFAULT, { apiUrl, ENDPOINTS, qs } from '@/lib/api/endpoints';

describe('qs', () => {
  it('returns an empty string without parameters', () => {
    expect(qs()).toBe('');
    expect(qs({})).toBe('');
    expect(qs({ a: undefined, b: null })).toBe('');
  });

  it('serialises defined values and skips nullish ones', () => {
    expect(qs({ page: 2, q: 'a b', active: false, skip: undefined })).toBe(
      '?page=2&q=a+b&active=false'
    );
  });
});

describe('ENDPOINTS', () => {
  it('is also the default export', () => {
    expect(ENDPOINTS_DEFAULT).toBe(ENDPOINTS);
  });

  it('builds every route under the REST prefix', () => {
    const calls: Array<[string, string]> = [
      [
        ENDPOINTS.entrySettlement('e/1', 'n 2', 'tok'),
        '/rest/v1/events/e%2F1/entries/n%202/settlement.pdf?access=tok',
      ],
      [
        ENDPOINTS.entrySettlement('e1', 'n2'),
        '/rest/v1/events/e1/entries/n2/settlement.pdf',
      ],
      [ENDPOINTS.signIn(), '/rest/v1/auth/signin'],
      [ENDPOINTS.signUp(), '/rest/v1/auth/signup'],
      [ENDPOINTS.fetchOAuth2Credentials(), '/rest/v1/auth/oauth2-credentials'],
      [
        ENDPOINTS.generateOAuth2Credentials(),
        '/rest/v1/auth/generate-oauth2-credentials',
      ],
      [
        ENDPOINTS.revokeOAuth2Credentials(),
        '/rest/v1/auth/revoke-oauth2-credentials',
      ],
      [ENDPOINTS.ssoProviders(), '/rest/v1/auth/sso/providers'],
      [ENDPOINTS.ssoIdentities(), '/rest/v1/auth/sso/identities'],
      [
        ENDPOINTS.ssoStart('g/x', { mode: 'login' }),
        '/rest/v1/auth/sso/g%2Fx/start?mode=login',
      ],
      [ENDPOINTS.ssoUnlink('oris'), '/rest/v1/auth/sso/oris/link'],
      [ENDPOINTS.myEvents({ page: 1 }), '/rest/v1/my-events?page=1'],
      [ENDPOINTS.adminDashboard(), '/rest/v1/admin/dashboard'],
      [ENDPOINTS.adminUsers({ q: 'x' }), '/rest/v1/admin/users?q=x'],
      [ENDPOINTS.adminUser(5), '/rest/v1/admin/users/5'],
      [
        ENDPOINTS.adminUserRequestEmailVerification(5),
        '/rest/v1/admin/users/5/request-email-verification',
      ],
      [ENDPOINTS.adminEvents(), '/rest/v1/admin/events'],
      [ENDPOINTS.adminSystemMessages(), '/rest/v1/admin/system-messages'],
      [ENDPOINTS.adminSystemMessage(3), '/rest/v1/admin/system-messages/3'],
      [ENDPOINTS.adminCzechRankingOverview(), '/rest/v1/admin/ranking/czech'],
      [
        ENDPOINTS.adminCzechRankingSnapshots({ year: 2026 }),
        '/rest/v1/admin/ranking/czech/snapshots?year=2026',
      ],
      [
        ENDPOINTS.adminCzechRankingEventResults(),
        '/rest/v1/admin/ranking/czech/event-results',
      ],
      [
        ENDPOINTS.adminCzechRankingOrisSync(),
        '/rest/v1/admin/ranking/czech/oris-sync',
      ],
      [
        ENDPOINTS.adminRegistrationSyncStatus(),
        '/rest/v1/admin/registrations/sync-status',
      ],
      [
        ENDPOINTS.adminRegistrations({ limit: 10 }),
        '/rest/v1/admin/registrations?limit=10',
      ],
      [
        ENDPOINTS.adminRegistrationClubs(),
        '/rest/v1/admin/registrations/clubs',
      ],
      [
        ENDPOINTS.adminRegistrationOrisSync(),
        '/rest/v1/admin/registrations/oris-sync',
      ],
      [ENDPOINTS.events({ page: 2 }), '/rest/v1/events?page=2'],
      [ENDPOINTS.eventDetail('e1'), '/rest/v1/events/e1'],
      [
        ENDPOINTS.eventSlugAvailability({ slug: 's' }),
        '/rest/v1/events/slug-availability?slug=s',
      ],
      [ENDPOINTS.updateEventSlug('e1'), '/rest/v1/events/e1/slug'],
      [ENDPOINTS.generateEventPassword(), '/rest/v1/events/generate-password'],
      [ENDPOINTS.revokeEventPassword(), '/rest/v1/events/revoke-password'],
      [ENDPOINTS.searchExternalEvents(), '/rest/v1/events/import/search'],
      [ENDPOINTS.importEventPreview(), '/rest/v1/events/import/preview'],
      [
        ENDPOINTS.syncOfficialResults('e1'),
        '/rest/v1/events/e1/import/sync-official-results',
      ],
      [
        ENDPOINTS.deleteEventCompetitors('e1'),
        '/rest/v1/events/e1/competitors',
      ],
      [ENDPOINTS.deleteEventData('e1'), '/rest/v1/events/e1/delete-data'],
      [ENDPOINTS.deleteEvent('e1'), '/rest/v1/events/e1'],
      [ENDPOINTS.uploadEventImage('e1'), '/rest/v1/events/e1/image'],
      [ENDPOINTS.deleteEventImage('e1'), '/rest/v1/events/e1/image'],
      [
        ENDPOINTS.eventRentalCardsImport('e1'),
        '/rest/v1/events/e1/rental-cards/import',
      ],
      [
        ENDPOINTS.eventEntryAvailability('e1'),
        '/rest/v1/events/e1/entry-availability',
      ],
      [ENDPOINTS.eventEntryStats('e1'), '/rest/v1/events/e1/entry-stats'],
      [
        ENDPOINTS.eventEntryPaymentMethods('e1'),
        '/rest/v1/events/e1/entry-payment-methods',
      ],
      [ENDPOINTS.eventEntries('e1'), '/rest/v1/events/e1/entries'],
      [
        ENDPOINTS.eventPaymentInsights('e1'),
        '/rest/v1/events/e1/insights/payments',
      ],
      [
        ENDPOINTS.eventPayments('e1', { status: 'PAID' }),
        '/rest/v1/events/e1/payments?status=PAID',
      ],
      [
        ENDPOINTS.entryPayments('e1', 'n1'),
        '/rest/v1/events/e1/entries/n1/payments',
      ],
      [
        ENDPOINTS.eventChangelog('e1', { page: 1 }),
        '/rest/v1/events/e1/changelog?page=1',
      ],
      [
        ENDPOINTS.markChangelogProcessed('e1', 9),
        '/rest/v1/events/e1/changelog/9/processed',
      ],
      [
        ENDPOINTS.registrationLookup({ q: 'ABC' }),
        '/rest/v1/registration/lookup?q=ABC',
      ],
      [ENDPOINTS.registrationClubs(), '/rest/v1/registration/clubs'],
      [
        ENDPOINTS.mapTile('basic', '256', 1, 2, 3, { lang: 'cs' }),
        '/rest/v1/maps/tiles/raster/basic/256/1/2/3?lang=cs',
      ],
      [ENDPOINTS.mapTileSession(), '/rest/v1/maps/tiles/session'],
      [ENDPOINTS.uploadIofXml(), '/rest/v1/upload/iof'],
    ];
    for (const [actual, expected] of calls) {
      expect(actual).toBe(expected);
    }
  });
});

describe('apiUrl', () => {
  it('prefixes the configured base URL without duplicate slashes', () => {
    expect(apiUrl('eventDetail', 'e1')).toBe(
      'https://api.test/rest/v1/events/e1'
    );
    expect(apiUrl('events', { page: 1 })).toBe(
      'https://api.test/rest/v1/events?page=1'
    );
  });
});
