import { describe, expect, it } from 'vitest';
import PATHNAMES_DEFAULT, { PATHNAMES } from '@/lib/paths/pathnames';

type RouteRef = { to: string; params: object };

describe('PATHNAMES', () => {
  it('is also the default export', () => {
    expect(PATHNAMES_DEFAULT).toBe(PATHNAMES);
  });

  it('maps static pages to router paths', () => {
    const statics: Array<[RouteRef, string]> = [
      [PATHNAMES.home(), '/'],
      [PATHNAMES.about(), '/about'],
      [PATHNAMES.contact(), '/contact'],
      [PATHNAMES.event(), '/event'],
      [PATHNAMES.myEvents(), '/my-events'],
      [PATHNAMES.adminDevices(), '/admin/devices'],
      [PATHNAMES.adminDashboard(), '/admin'],
      [PATHNAMES.adminUsers(), '/admin/users'],
      [PATHNAMES.adminEvents(), '/admin/events'],
      [PATHNAMES.adminSystemMessages(), '/admin/system-messages'],
      [PATHNAMES.adminCzechRanking(), '/admin/ranking/czech'],
      [PATHNAMES.adminRegistrations(), '/admin/registrations'],
      [PATHNAMES.checkout(), '/checkout'],
      [PATHNAMES.profile(), '/profile'],
      [PATHNAMES.blog(), '/blog'],
      [PATHNAMES.settings(), '/settings'],
      [PATHNAMES.signIn(), '/auth/signin'],
      [PATHNAMES.forgotPassword(), '/auth/forgot-password'],
      [PATHNAMES.ssoCallback(), '/auth/sso/callback'],
      [PATHNAMES.getVerifyEmail(), '/auth/verify-email'],
      [PATHNAMES.getResetPassword(), '/auth/reset-password'],
    ];
    for (const [route, to] of statics) {
      expect(route).toEqual({ to, params: {} });
    }
  });

  it('builds event routes with params and public URLs', () => {
    expect(PATHNAMES.eventDetail('e1')).toEqual({
      to: '/events/$eventId',
      params: { eventId: 'e1' },
      url: '/e/e1',
    });
    expect(PATHNAMES.eventReport('e1').url).toBe('/events/e1/manage/report');
    expect(PATHNAMES.eventInsights('e1').url).toBe(
      '/events/e1/manage/insights'
    );
    expect(PATHNAMES.eventEntries('e1').url).toBe('/events/e1/entries');
    expect(PATHNAMES.eventEntryDetail('e1', 'n1')).toEqual({
      to: '/events/$eventId/entries/$entryId',
      params: { eventId: 'e1', entryId: 'n1' },
      url: '/events/e1/entries/n1',
    });
    expect(PATHNAMES.eventEntryEdit('e1', 'n1').url).toBe(
      '/events/e1/entries/n1/edit'
    );
  });

  it('builds parameterised routes without URLs', () => {
    const routes: Array<[RouteRef, string, object]> = [
      [
        PATHNAMES.eventAnomalyInsight('e1'),
        '/events/$eventId/manage/insights/anomalies',
        { eventId: 'e1' },
      ],
      [
        PATHNAMES.eventCardInsight('e1'),
        '/events/$eventId/manage/insights/cards',
        { eventId: 'e1' },
      ],
      [
        PATHNAMES.eventEntryInsight('e1'),
        '/events/$eventId/manage/insights/entries',
        { eventId: 'e1' },
      ],
      [
        PATHNAMES.eventPaymentInsight('e1'),
        '/events/$eventId/manage/insights/payments',
        { eventId: 'e1' },
      ],
      [
        PATHNAMES.eventSettings('e1'),
        '/events/$eventId/manage/settings',
        { eventId: 'e1' },
      ],
      [
        PATHNAMES.classDetail('e1', 'c1'),
        '/events/$eventId/class/$classId',
        { eventId: 'e1', classId: 'c1' },
      ],
      [
        PATHNAMES.verifyEmail('tok'),
        '/auth/verify-email/$token',
        { token: 'tok' },
      ],
      [
        PATHNAMES.resetPassword('tok'),
        '/auth/reset-password/$token',
        { token: 'tok' },
      ],
    ];
    for (const [route, to, params] of routes) {
      expect(route).toEqual({ to, params });
    }
  });
});
