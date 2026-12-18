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
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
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
  authorId: 'owner',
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
      to: '/events/race/settings',
      search: { tab: 'files' },
      replace: true,
    });
  });
});
