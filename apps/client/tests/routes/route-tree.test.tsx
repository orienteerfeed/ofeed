import { render, screen } from '@testing-library/react';
import {
  createMemoryHistory,
  createRouter,
  redirect,
  RouterProvider,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const page = (name: string) =>
    function MockPage(props: Record<string, unknown>) {
      return (
        <div data-testid="page" data-page={name}>
          {JSON.stringify(props)}
        </div>
      );
    };
  class ForbiddenError extends Error {
    status = 403 as const;
    constructor(message = 'Forbidden') {
      super(message);
      this.name = 'ForbiddenError';
    }
  }
  return {
    page,
    ForbiddenError,
    requireAuth: vi.fn(async () => ({ user: { id: 1 } })),
    requireAdminOrForbidden: vi.fn(async () => ({ user: { id: 1 } })),
    requireEventAccess: vi.fn(async () => ({ session: {}, event: {} })),
    requireEventStaffAccess: vi.fn(async () => ({ session: {}, event: {} })),
    requireEventAccessOrForbidden: vi.fn(async () => ({
      session: {},
      event: {},
    })),
  };
});

vi.mock('@/lib/guards', () => ({
  ForbiddenError: mocks.ForbiddenError,
  requireAuth: mocks.requireAuth,
  requireAdmin: vi.fn(),
  requireAdminOrForbidden: mocks.requireAdminOrForbidden,
  requireEventAccess: mocks.requireEventAccess,
  requireEventStaffAccess: mocks.requireEventStaffAccess,
  requireEventAccessOrForbidden: mocks.requireEventAccessOrForbidden,
}));
vi.mock('@/providers', () => ({
  AppProviders: ({ children }: { children: ReactNode }) => (
    <div data-testid="app-providers">{children}</div>
  ),
}));
vi.mock('@/pages', () => {
  const names = [
    'AboutPage',
    'AcceptInvitationPage',
    'CreateOrganizationPage',
    'OrganizationDetailPage',
    'OrganizerWorkspacePage',
    'AdminCzechRankingPage',
    'AdminDashboardPage',
    'AdminEventsPage',
    'AdminRegistrationsPage',
    'AdminSystemMessagesPage',
    'AdminUsersPage',
    'CheckoutPage',
    'EventEntriesManagePage',
    'EventEntryOrderDetailPage',
    'EventEntryOrderEditPage',
    'EventPage',
    'EventReportPage',
    'EventSettingsPage',
    'ForgotPasswordPage',
    'MyEventsPage',
    'NotAuthorizedPage',
    'NotFoundPage',
    'ProfilePage',
    'ReportPage',
    'ResetPasswordPage',
    'RoadmapPage',
    'SignInPage',
    'SignUpPage',
    'SsoCallbackPage',
    'VerifyEmailPage',
  ];
  return Object.fromEntries(names.map(name => [name, mocks.page(name)]));
});
vi.mock('@/pages/Home/HomePage', () => ({ HomePage: mocks.page('HomePage') }));
vi.mock('@/pages/Notifications/NotificationsPage', () => ({
  NotificationsPage: mocks.page('NotificationsPage'),
}));
vi.mock('@/pages/Admin/AdminSystemDevicesPage', () => ({
  AdminSystemDevicesPage: mocks.page('AdminSystemDevicesPage'),
}));
vi.mock('@/pages/Event/Insights/EventInsightsPage', () => ({
  EventInsightsPage: mocks.page('EventInsightsPage'),
}));
vi.mock('@/pages/Event/Insights/EventAnomalyInsightPage', () => ({
  EventAnomalyInsightPage: mocks.page('EventAnomalyInsightPage'),
}));
vi.mock('@/pages/Event/Insights/EventCardInsightPage', () => ({
  EventCardInsightPage: mocks.page('EventCardInsightPage'),
}));
vi.mock('@/pages/Event/Insights/EventDeviceInsightPage', () => ({
  EventDeviceInsightPage: mocks.page('EventDeviceInsightPage'),
}));
vi.mock('@/pages/Event/Insights/EventRadioPunchesPage', () => ({
  EventRadioPunchesPage: mocks.page('EventRadioPunchesPage'),
}));
vi.mock('@/pages/Event/Insights/EventEntryInsightPage', () => ({
  EventEntryInsightPage: mocks.page('EventEntryInsightPage'),
}));
vi.mock('@/pages/Event/Insights/EventPaymentInsightPage', () => ({
  EventPaymentInsightPage: mocks.page('EventPaymentInsightPage'),
}));

import { routeTree } from '@/routeTree.gen';

async function visit(path: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  await router.load();
  return router;
}

async function renderedPage(): Promise<{
  name: string | null;
  props: unknown;
}> {
  const element = await screen.findByTestId('page');
  return {
    name: element.getAttribute('data-page'),
    props: JSON.parse(element.textContent ?? 'null'),
  };
}

afterEach(() => {
  // Guards may run more than once per navigation (initial load + reload), so
  // failing tests install persistent implementations; restore the defaults.
  const allow = async () => ({ user: { id: 1 } });
  mocks.requireAuth.mockReset().mockImplementation(allow);
  mocks.requireAdminOrForbidden.mockReset().mockImplementation(allow);
  mocks.requireEventAccess.mockClear();
  mocks.requireEventStaffAccess.mockClear();
  mocks.requireEventAccessOrForbidden.mockClear();
  vi.restoreAllMocks();
});

describe('report route', () => {
  it('passes only an allowlisted screen label and type to the page', async () => {
    await visit('/report?from=events&type=feature');
    expect((await renderedPage()).props).toEqual({
      from: 'events',
      type: 'feature',
    });
  });

  it.each([
    '/report?from=//evil.example&type=spam',
    '/report?from=https://evil.example',
    '/report?from=%2Fauth%2Freset-password%2Fsynthetic-value',
    '/report?from=unrecognized-screen',
  ])(
    'drops raw paths, unknown screen labels and unsupported report types (%s)',
    async path => {
      await visit(path);
      expect((await renderedPage()).props).toEqual({});
    }
  );
});

describe('route tree', () => {
  it.each([
    ['/', 'HomePage'],
    ['/about', 'AboutPage'],
    ['/roadmap', 'RoadmapPage'],
    ['/checkout', 'CheckoutPage'],
    ['/auth/signin', 'SignInPage'],
    ['/auth/signup', 'SignUpPage'],
    ['/auth/forgot-password', 'ForgotPasswordPage'],
    ['/auth/reset-password/tok', 'ResetPasswordPage'],
    ['/auth/verify-email/tok', 'VerifyEmailPage'],
    ['/events/e1/manage/insights/cards', 'EventCardInsightPage'],
    ['/events/e1/manage/insights/devices', 'EventDeviceInsightPage'],
    ['/events/e1/manage/insights/punches', 'EventRadioPunchesPage'],
    ['/events/e1/manage/insights/anomalies', 'EventAnomalyInsightPage'],
    ['/events/e1/manage/insights/entries', 'EventEntryInsightPage'],
    ['/events/e1/manage/insights/payments', 'EventPaymentInsightPage'],
    ['/events/e1/manage/insights', 'EventInsightsPage'],
  ])('renders %s with %s inside the app providers', async (path, name) => {
    await visit(path);
    expect((await renderedPage()).name).toBe(name);
    expect(screen.getByTestId('app-providers')).toBeInTheDocument();
  });

  it.each([
    ['/my-events', 'MyEventsPage'],
    ['/profile', 'ProfilePage'],
    ['/notifications', 'NotificationsPage'],
  ])('requires sign-in for %s', async (path, name) => {
    await visit(path);
    expect((await renderedPage()).name).toBe(name);
    expect(mocks.requireAuth).toHaveBeenCalledWith({
      location: expect.objectContaining({ pathname: path }),
    });
  });

  it.each([
    ['/admin', 'AdminDashboardPage'],
    ['/admin/users', 'AdminUsersPage'],
    ['/admin/events', 'AdminEventsPage'],
    ['/admin/devices', 'AdminSystemDevicesPage'],
    ['/admin/registrations', 'AdminRegistrationsPage'],
    ['/admin/system-messages', 'AdminSystemMessagesPage'],
    ['/admin/ranking/czech', 'AdminCzechRankingPage'],
  ])('requires an administrator for %s', async (path, name) => {
    await visit(path);
    expect((await renderedPage()).name).toBe(name);
    expect(mocks.requireAdminOrForbidden).toHaveBeenCalled();
  });

  it('redirects the former radio punches URL into event management', async () => {
    const router = await visit('/events/e1/insights/punches?card=123#newest');
    expect((await renderedPage()).name).toBe('EventRadioPunchesPage');
    expect(router.state.location.pathname).toBe(
      '/events/e1/manage/insights/punches'
    );
    expect(router.state.location.searchStr).toBe('?card=123');
    expect(router.state.location.hash).toBe('newest');
  });

  it('guards radio punches through the event management insights route', async () => {
    await visit('/events/e1/manage/insights/punches');
    expect((await renderedPage()).name).toBe('EventRadioPunchesPage');
    expect(mocks.requireEventStaffAccess).toHaveBeenCalled();
    expect(mocks.requireEventAccess).toHaveBeenCalled();
  });

  it('opens event settings to the event team via the staff guard', async () => {
    await visit('/events/e1/manage/settings');
    expect((await renderedPage()).name).toBe('EventSettingsPage');
    expect(mocks.requireEventStaffAccess).toHaveBeenCalledWith({
      location: expect.objectContaining({
        pathname: '/events/e1/manage/settings',
      }),
      params: expect.objectContaining({ eventId: 'e1' }),
    });
    expect(mocks.requireEventAccess).not.toHaveBeenCalled();
  });

  it.each([
    ['/organizer', 'OrganizerWorkspacePage', null],
    ['/organizer/organizations/new', 'CreateOrganizationPage', null],
    [
      '/organizer/organizations/o1?tab=members',
      'OrganizationDetailPage',
      { organizationId: 'o1', tab: 'members' },
    ],
    [
      '/organizer/organizations/o1?tab=bogus',
      'OrganizationDetailPage',
      { organizationId: 'o1', tab: 'details' },
    ],
    [
      '/organizer/invitations/organization/tok',
      'AcceptInvitationPage',
      { kind: 'organization', token: 'tok' },
    ],
    [
      '/organizer/invitations/event/tok',
      'AcceptInvitationPage',
      { kind: 'event', token: 'tok' },
    ],
  ])('requires sign-in for organizer route %s', async (path, name, props) => {
    await visit(path);
    const page = await renderedPage();
    expect(page.name).toBe(name);
    if (props) expect(page.props).toEqual(props);
    expect(mocks.requireAuth).toHaveBeenCalled();
  });

  it.each([
    ['/events/e1/entries', 'EventEntriesManagePage'],
    ['/events/e1/entries/n1', 'EventEntryOrderDetailPage'],
    ['/events/e1/entries/n1/edit', 'EventEntryOrderEditPage'],
  ])('requires event access for %s', async (path, name) => {
    await visit(path);
    expect((await renderedPage()).name).toBe(name);
    expect(mocks.requireEventAccess).toHaveBeenCalledWith({
      location: expect.objectContaining({ pathname: path }),
      params: expect.objectContaining({ eventId: 'e1' }),
    });
  });

  it('lets entry detail links with an access token skip the event guard', async () => {
    await visit('/events/e1/entries/n1?access=secret');
    expect((await renderedPage()).name).toBe('EventEntryOrderDetailPage');
    expect(mocks.requireEventAccess).not.toHaveBeenCalled();
  });

  it('guards the event report without redirecting', async () => {
    await visit('/events/e1/manage/report');
    expect((await renderedPage()).name).toBe('EventReportPage');
    expect(mocks.requireEventAccessOrForbidden).toHaveBeenCalledWith({
      params: expect.objectContaining({ eventId: 'e1' }),
    });
  });

  it.each(['/events/e1', '/e/e1'])(
    'parses event page search defaults on %s',
    async path => {
      await visit(path);
      expect(await renderedPage()).toEqual({
        name: 'EventPage',
        props: { eventId: 'e1', tab: 'info', showFavorites: false },
      });
    }
  );

  it.each(['/events/e1', '/e/e1'])(
    'passes the tab and favourites view on %s',
    async path => {
      await visit(`${path}?tab=results&view=favorites`);
      expect((await renderedPage()).props).toEqual({
        eventId: 'e1',
        tab: 'results',
        showFavorites: true,
      });
    }
  );

  it('ignores unknown event views', async () => {
    const router = await visit('/events/e1?view=bogus');
    expect((await renderedPage()).props).toEqual({
      eventId: 'e1',
      tab: 'info',
      showFavorites: false,
    });
    expect(router.state.location.search).not.toHaveProperty('view', 'bogus');
  });

  it('normalises SSO callback search parameters', async () => {
    await visit('/auth/sso/callback?status=ok&mode=link&reason=expired');
    expect(await renderedPage()).toEqual({
      name: 'SsoCallbackPage',
      props: { status: 'ok', mode: 'link', reason: 'expired' },
    });
  });

  it('falls back to safe SSO callback defaults for invalid input', async () => {
    await visit(
      `/auth/sso/callback?status=weird&mode=other&reason=${'x'.repeat(80)}`
    );
    expect((await renderedPage()).props).toEqual({
      status: 'error',
      mode: 'login',
    });
  });

  it('renders the not found page for unknown paths', async () => {
    await visit('/does-not-exist');
    expect((await renderedPage()).name).toBe('NotFoundPage');
  });

  it('follows a sign-in redirect thrown by a guard', async () => {
    mocks.requireAuth.mockImplementation(async () => {
      throw redirect({
        to: '/auth/signin',
        search: { redirect: '/my-events' },
      });
    });
    const router = await visit('/my-events');
    expect((await renderedPage()).name).toBe('SignInPage');
    expect(router.state.location.pathname).toBe('/auth/signin');
  });

  it('renders the not authorized page when a guard throws ForbiddenError', async () => {
    mocks.requireAdminOrForbidden.mockRejectedValue(new mocks.ForbiddenError());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await visit('/admin');
    expect((await renderedPage()).name).toBe('NotAuthorizedPage');
  });

  it('treats any error with status 403 as not authorized', async () => {
    mocks.requireAuth.mockRejectedValue(
      Object.assign(new Error('nope'), { status: 403 })
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await visit('/profile');
    expect((await renderedPage()).name).toBe('NotAuthorizedPage');
  });

  it('shows a generic error for other failures', async () => {
    mocks.requireAuth.mockRejectedValue(new Error('kaboom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await visit('/profile');
    expect(await screen.findByText('Error: kaboom')).toBeInTheDocument();
    expect(screen.queryByTestId('page')).not.toBeInTheDocument();
  });
});
