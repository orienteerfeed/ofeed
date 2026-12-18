import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../utils/router';

const auth = vi.hoisted(() => ({
  user: null as null | {
    firstname: string;
    lastname: string;
    role?: string;
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('@/stores/auth', () => ({
  useUser: () => auth.user,
}));
vi.mock('../../../src/components/molecules', () => ({
  LanguageSelector: () => null,
  ThemeToggleButton: () => null,
  NotificationBell: () => <button type="button">bell</button>,
  UserMenu: ({ user }: { user: { initials: string } }) => (
    <span>menu-{user.initials}</span>
  ),
}));

const { AdminPageLayout } =
  await import('../../../src/templates/AdminPageLayout');
const { Sidebar } = await import('../../../src/components/organisms/Sidebar');
const { SideNavigation } =
  await import('../../../src/components/organisms/SideNavigation');

function getSidebar(): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    '[data-sidebar="sidebar"]'
  );
  if (!element) throw new Error('Admin sidebar not rendered');
  return element;
}

beforeEach(() => {
  auth.user = null;
  window.innerWidth = 1440;
});

describe('AdminPageLayout', () => {
  it('renders the admin sidebar, breadcrumbs and main content', async () => {
    auth.user = { firstname: 'Jan', lastname: 'Novák', role: 'ADMIN' };
    await renderWithRouter(
      <AdminPageLayout
        activeItem="dashboard"
        breadcrumbs={[
          { label: 'Pages.Admin.Common.Zone', to: '/admin' },
          { label: 'Pages.Admin.Navigation.Dashboard' },
        ]}
      >
        <h1>Dashboard body</h1>
      </AdminPageLayout>,
      { initialPath: '/admin' }
    );

    expect(
      screen.getByRole('heading', { name: 'Dashboard body' })
    ).toBeInTheDocument();
    const sidebar = within(getSidebar());
    const dashboardLink = sidebar.getByRole('link', {
      name: 'Pages.Admin.Navigation.Dashboard',
    });
    expect(dashboardLink).toHaveAttribute('aria-current', 'page');
    expect(
      sidebar.getByRole('link', { name: 'Pages.Admin.Navigation.Users' })
    ).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Jan Novák')).toBeInTheDocument();
    expect(screen.getByText('JN')).toBeInTheDocument();
    expect(screen.getByText('menu-JN')).toBeInTheDocument();
    expect(screen.getByText('bell')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Pages.Admin.Navigation.BackToSite' })
    ).toHaveAttribute('href', '/');

    const trigger = screen.getByRole('button', {
      name: 'Pages.Admin.Common.ToggleSidebar',
    });
    fireEvent.click(trigger);
    fireEvent.click(trigger);
  });

  it('falls back to an ADMIN placeholder without a signed-in user', async () => {
    await renderWithRouter(
      <AdminPageLayout
        activeItem="users"
        breadcrumbs={[{ label: 'Pages.Admin.Navigation.Users' }]}
      >
        <p>Users</p>
      </AdminPageLayout>,
      { initialPath: '/admin' }
    );
    expect(screen.getByText('AD')).toBeInTheDocument();
    expect(screen.queryByText('bell')).not.toBeInTheDocument();
    expect(
      within(getSidebar()).getByRole('link', {
        name: 'Pages.Admin.Navigation.Users',
      })
    ).toHaveAttribute('aria-current', 'page');
  });
});

describe('Sidebar', () => {
  it('lists routes, marks the active one and closes', async () => {
    const onClose = vi.fn();
    await renderWithRouter(
      <Sidebar
        open
        onClose={onClose}
        routes={[
          { name: 'Home', path: '/', icon: <span>H</span> },
          { name: 'Profile', path: '/profile' },
        ]}
      />,
      { initialPath: '/profile' }
    );
    const nav = screen.getByRole('navigation', {
      name: 'Pages.Admin.Common.Navigation',
    });
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(nav).getByRole('link', { name: /Home/ })).not.toHaveAttribute(
      'aria-current'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('marks the home route active on /', async () => {
    await renderWithRouter(
      <Sidebar
        open={false}
        onClose={vi.fn()}
        routes={[{ name: 'Home', path: '/' }]}
      />,
      { initialPath: '/' }
    );
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });
});

describe('SideNavigation', () => {
  it('renders translated items with the active one marked', async () => {
    await renderWithRouter(<SideNavigation t={(key: string) => key} />, {
      initialPath: '/',
    });
    expect(
      screen.getByRole('link', { name: 'Route.Dashboard' })
    ).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByRole('link', { name: 'Route.Events' })
    ).not.toHaveAttribute('aria-current');
    expect(
      screen.getByRole('link', { name: 'Route.Finances' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Route.Settings' })
    ).toBeInTheDocument();
  });
});
