import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type QueryState = {
  loading: boolean;
  error?: Error;
  data?: unknown;
  refetch: () => Promise<void>;
};

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: {} as { tab?: string },
  user: { id: 'owner' } as { id: string } | null,
  isAdmin: false,
  query: {
    loading: false,
    refetch: vi.fn(),
  } as QueryState,
  access: {
    loading: false,
    roles: [] as string[],
    permissions: [] as string[],
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { message?: string }) =>
      options?.message ? `${key}:${options.message}` : key,
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ eventId: 'race' }),
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@apollo/client/react', () => ({
  useQuery: () => mocks.query,
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: mocks.user, isAdmin: () => mocks.isAdmin }),
}));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    loading: mocks.access.loading,
    error: null,
    roles: mocks.access.roles,
    organizationId: null,
    can: (permission: string) => mocks.access.permissions.includes(permission),
  }),
}));
vi.mock('@/pages/Event/Settings/EventStaffSettingsTab', () => ({
  EventStaffSettingsTab: () => <p>team-tab</p>,
}));
vi.mock('@/pages/Event/Settings/EventCashdeskCard', () => ({
  EventCashdeskCard: ({ canUpdate }: { canUpdate: boolean }) => (
    <p>cashdesk-card:{String(canUpdate)}</p>
  ),
}));
vi.mock('@/pages/Event/Settings/EventReactionSettingsCard', () => ({
  EventReactionSettingsCard: ({ canUpdate }: { canUpdate: boolean }) => (
    <p>reactions-card:{String(canUpdate)}</p>
  ),
}));
vi.mock('@/pages/Event/Settings/EventTimingPrecisionCard', () => ({
  EventTimingPrecisionCard: ({ canUpdate }: { canUpdate: boolean }) => (
    <p>timing-tab:{String(canUpdate)}</p>
  ),
}));
vi.mock('@/pages/Event/Settings/EventDataSourceCard', () => ({
  EventDataSourceCard: ({ canUpdate }: { canUpdate: boolean }) => (
    <p>source-tab:{String(canUpdate)}</p>
  ),
}));
vi.mock('@/pages/Event/Settings/EventIofExportCard', () => ({
  EventIofExportCard: ({ eventId }: { eventId: string }) => (
    <p>iof-export:{eventId}</p>
  ),
}));
vi.mock('@/pages/Event/Settings/EventIntegrationsTab', () => ({
  EventIntegrationsTab: () => <p>integrations-tab</p>,
}));
vi.mock('@/pages/Event/Settings/ExternalSyncTab', () => ({
  ExternalSyncTab: ({ externalEventId }: { externalEventId: string }) => (
    <div>sync-tab:{externalEventId}</div>
  ),
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({
    active,
    children,
  }: {
    active: string;
    children: ReactNode;
  }) => <main data-section={active}>{children}</main>,
}));
vi.mock('@/pages', () => ({
  NotAuthorizedPage: () => <p>not-authorized</p>,
}));
vi.mock('@/pages/Event/Insights/EventDeviceInsightPage', () => ({
  EventDeviceSettingsPanel: () => <p>devices-panel</p>,
}));
vi.mock('@/pages/Event/Settings/GeneralSettingsTab', () => ({
  GeneralSettingsTab: ({ password }: { password: string }) => (
    <p>general-tab:{password}</p>
  ),
}));
vi.mock('@/pages/Event/Settings/FilesSettingsTab', () => ({
  FilesSettingsTab: () => <p>files-tab</p>,
}));
vi.mock('@/pages/Event/Settings/ClassesSettingsTab', () => ({
  ClassesSettingsTab: () => <p>classes-tab</p>,
}));
vi.mock('@/pages/Event/Settings/CoursesSettingsTab', () => ({
  CoursesSettingsTab: () => <p>courses-tab</p>,
}));
vi.mock('@/pages/Event/Settings/ServicesSettingsTab', () => ({
  ServicesSettingsTab: () => <p>services-tab</p>,
}));
vi.mock('@/pages/Event/Settings/EventVisibilityCard', () => ({
  EventVisibilityCard: ({ isPublished }: { isPublished: boolean }) => (
    <p>visibility:{String(isPublished)}</p>
  ),
}));

import { EventSettingsPage } from '@/pages/Event/Settings/EventSettingsPage';

const event = {
  id: 'race',
  name: 'Sprint championship',
  date: '2026-12-04T10:00:00.000Z',
  timezone: 'Europe/Prague',
  sportId: 1,
  organizer: 'SK',
  location: 'Brno',
  published: true,
  createdById: 1,
  externalSource: 'ORIS',
  externalEventId: '123',
  country: { countryCode: 'CZ', countryName: 'Czechia' },
  eventPassword: { password: 'secret', expiresAt: '2026-12-31' },
  classes: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.search = {};
  mocks.user = { id: 'owner' };
  mocks.isAdmin = false;
  mocks.query = { loading: false, data: { event }, refetch: vi.fn() };
  mocks.access = { loading: false, roles: ['OWNER'], permissions: [] };
});

describe('EventSettingsPage', () => {
  it('shows a loading status before data arrives', () => {
    mocks.query = { loading: true, refetch: vi.fn() };
    render(<EventSettingsPage />);

    expect(screen.getByRole('status')).toHaveTextContent(
      'Pages.Event.Settings.Loading'
    );
  });

  it('shows a translated error alert', () => {
    mocks.query = {
      loading: false,
      error: new Error('network down'),
      refetch: vi.fn(),
    };
    render(<EventSettingsPage />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Settings.ErrorLoading:network down'
    );
  });

  it('denies access to users who do not own the event', () => {
    mocks.user = { id: 'someone-else' };
    mocks.access = { loading: false, roles: [], permissions: [] };
    render(<EventSettingsPage />);

    expect(screen.getByText('not-authorized')).toBeInTheDocument();
  });

  it('renders the heading, event name and general tab for the owner', () => {
    render(<EventSettingsPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Event.Settings.Title',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Sprint championship')).toBeInTheDocument();
    expect(screen.getByText('visibility:true')).toBeInTheDocument();
    expect(screen.getByText('general-tab:secret')).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(5);
  });

  it('lets an admin open settings of another user', () => {
    mocks.user = { id: 'admin' };
    mocks.isAdmin = true;
    mocks.query = {
      loading: false,
      data: { event: { ...event, eventPassword: null } },
      refetch: vi.fn(),
    };
    render(<EventSettingsPage />);

    expect(screen.getByText('general-tab:')).toBeInTheDocument();
  });

  it.each([
    ['classes', 'classes-tab'],
    ['devices', 'devices-panel'],
    ['services', 'services-tab'],
    ['files', 'files-tab'],
  ])('opens the %s tab from the search param', (tab, content) => {
    mocks.search = { tab };
    render(<EventSettingsPage />);

    expect(screen.getByText(content)).toBeInTheDocument();
  });

  it('navigates when another tab is selected', () => {
    render(<EventSettingsPage />);

    const filesTab = screen.getByRole('tab', {
      name: 'Pages.Event.Settings.Tabs.Files',
    });
    fireEvent.mouseDown(filesTab, { button: 0 });
    fireEvent.click(filesTab);

    expect(mocks.navigate).toHaveBeenCalledWith({
      to: '/events/race/manage/settings',
      search: { tab: 'files' },
      replace: true,
    });
  });

  it.each([
    [['payments.read'], 'cashdesk-card:false'],
    [['payments.read', 'payments.refund'], 'cashdesk-card:true'],
    [[], null],
  ])('shows the cash desk limit for %j as %s', (permissions, text) => {
    mocks.access = {
      loading: false,
      roles: ['EVENT_DIRECTOR'],
      permissions: ['event.read', 'event.members.read', ...permissions],
    };
    mocks.search = { tab: 'team' };
    render(<EventSettingsPage />);
    if (text) expect(screen.getByText(text)).toBeInTheDocument();
    else expect(screen.queryByText(/cashdesk-card/)).not.toBeInTheDocument();
  });

  it('adds the team and timing tabs when the access summary allows them', () => {
    mocks.access = {
      loading: false,
      roles: ['OWNER'],
      permissions: ['event.read', 'event.update', 'event.members.read'],
    };
    mocks.search = { tab: 'timing' };
    render(<EventSettingsPage />);

    expect(screen.getAllByRole('tab')).toHaveLength(8);
    expect(screen.getByText('timing-tab:true')).toBeInTheDocument();
  });

  it('shows only permitted tabs to event staff who do not own the event', () => {
    mocks.user = { id: 'referee' };
    mocks.access = {
      loading: false,
      roles: ['REFEREE'],
      permissions: ['event.read', 'event.members.read'],
    };
    render(<EventSettingsPage />);

    const tabs = screen.getAllByRole('tab').map(tab => tab.textContent);
    // The data source comes right after General, so staff land on it.
    expect(tabs).toEqual([
      'Pages.Event.Settings.Tabs.DataSource',
      'Pages.Event.Settings.Tabs.Timing',
      'Pages.Event.Settings.Tabs.Team',
    ]);
    expect(screen.getByText('source-tab:false')).toBeInTheDocument();
    expect(screen.queryByText(/visibility:/)).not.toBeInTheDocument();
  });

  it('treats an explicit OWNER membership like the legacy author', () => {
    mocks.user = { id: 'new-owner' };
    mocks.access = {
      loading: false,
      roles: ['OWNER'],
      permissions: ['event.read', 'event.update', 'event.members.read'],
    };
    render(<EventSettingsPage />);

    expect(screen.getByText('general-tab:secret')).toBeInTheDocument();
  });

  it('keeps a viewer without update permission in read-only timing', () => {
    mocks.user = { id: 'viewer' };
    mocks.access = {
      loading: false,
      roles: ['VIEWER'],
      permissions: ['event.read'],
    };
    render(<EventSettingsPage />);

    expect(screen.getAllByRole('tab')).toHaveLength(2);
    mocks.search = { tab: 'timing' };
    render(<EventSettingsPage />);
    expect(screen.getByText('timing-tab:false')).toBeInTheDocument();
  });

  it('shows the data source read-only without the integrations permission', () => {
    mocks.user = { id: 'viewer' };
    mocks.access = {
      loading: false,
      roles: ['VIEWER'],
      permissions: ['event.read'],
    };
    mocks.search = { tab: 'source' };
    render(<EventSettingsPage />);

    expect(screen.getByText('source-tab:false')).toBeInTheDocument();
    expect(screen.getByText('iof-export:race')).toBeInTheDocument();
  });

  it('offers the ORIS sync tab only when ORIS is the data source', () => {
    mocks.access = {
      loading: false,
      roles: ['OWNER'],
      permissions: ['event.read', 'event.integrations.manage'],
    };
    mocks.search = { tab: 'sync' };
    for (const dataSource of ['QUICKEVENT', null]) {
      mocks.query = {
        loading: false,
        data: { event: { ...event, dataSource } },
        refetch: vi.fn(),
      };
      const { unmount } = render(<EventSettingsPage />);
      expect(
        screen.queryByText('Pages.Event.Settings.Tabs.Sync')
      ).not.toBeInTheDocument();
      unmount();
    }

    mocks.query = {
      loading: false,
      data: { event: { ...event, dataSource: 'ORIS' } },
      refetch: vi.fn(),
    };
    render(<EventSettingsPage />);
    expect(screen.getByText('sync-tab:123')).toBeInTheDocument();
  });

  it('offers courses only to the owner of an event with the data source OFeed', () => {
    mocks.search = { tab: 'courses' };
    for (const dataSource of ['OFEED', 'ORIS', 'QUICKEVENT', 'IOF_XML', null]) {
      mocks.query = {
        loading: false,
        data: { event: { ...event, dataSource } },
        refetch: vi.fn(),
      };
      const { unmount } = render(<EventSettingsPage />);
      expect(screen.queryByText('courses-tab') !== null).toBe(
        dataSource === 'OFEED'
      );
      unmount();
    }
  });

  it('offers integrations only when OFeed computes the results', () => {
    mocks.search = { tab: 'integrations' };
    const visible = (
      dataSource: string | null,
      permissions = ['event.read', 'event.integrations.manage']
    ) => {
      mocks.access = { loading: false, roles: ['OWNER'], permissions };
      mocks.query = {
        loading: false,
        data: { event: { ...event, dataSource } },
        refetch: vi.fn(),
      };
      const { unmount } = render(<EventSettingsPage />);
      const shown = screen.queryByText('integrations-tab') !== null;
      unmount();
      return shown;
    };
    expect(visible('OFEED')).toBe(true);
    expect(visible('ORIS')).toBe(true);
    for (const source of ['QUICKEVENT', 'MEOS', 'IOF_XML', null])
      expect(visible(source)).toBe(false);
    expect(visible('OFEED', ['event.read'])).toBe(false);
  });

  it('adds the ORIS sync tab only for a linked event and integration managers', () => {
    mocks.access = {
      loading: false,
      roles: ['OWNER'],
      permissions: ['event.read', 'event.integrations.manage'],
    };
    mocks.search = { tab: 'sync' };
    mocks.query = {
      loading: false,
      data: { event: { ...event, dataSource: 'ORIS' } },
      refetch: vi.fn(),
    };
    const { unmount } = render(<EventSettingsPage />);
    expect(screen.getByText('sync-tab:123')).toBeInTheDocument();
    unmount();

    mocks.query = {
      loading: false,
      data: {
        event: { ...event, dataSource: 'ORIS', externalSource: 'EVENTOR' },
      },
      refetch: vi.fn(),
    };
    const { unmount: unmountEventor } = render(<EventSettingsPage />);
    expect(
      screen.queryByText('Pages.Event.Settings.Tabs.Sync')
    ).not.toBeInTheDocument();
    unmountEventor();

    mocks.query = {
      loading: false,
      data: { event: { ...event, dataSource: 'ORIS' } },
      refetch: vi.fn(),
    };
    mocks.access = {
      loading: false,
      roles: ['OWNER'],
      permissions: ['event.read'],
    };
    render(<EventSettingsPage />);
    expect(
      screen.queryByText('Pages.Event.Settings.Tabs.Sync')
    ).not.toBeInTheDocument();
  });
});
