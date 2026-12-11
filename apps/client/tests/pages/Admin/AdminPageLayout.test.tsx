import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithRouter } from '../../utils/router';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/stores/auth', () => ({
  useUser: () => ({
    id: 1,
    firstname: 'Jana',
    lastname: 'Kralova',
    role: 'ADMIN',
  }),
}));
vi.mock('@/components/organisms', async importOriginal => {
  const { SidebarTrigger } = await import('@/components/ui/sidebar');
  return {
    ...(await importOriginal<typeof import('@/components/organisms')>()),
    AdminHeader: ({
      breadcrumbs,
    }: {
      breadcrumbs: Array<{ label: string }>;
    }) => (
      <header>
        <SidebarTrigger />
        {breadcrumbs.map(crumb => (
          <span key={crumb.label}>{crumb.label}</span>
        ))}
      </header>
    ),
  };
});

import { AdminPageLayout } from '@/templates/AdminPageLayout';

describe('AdminPageLayout', () => {
  it('renders the admin navigation, breadcrumbs and page content', async () => {
    await renderWithRouter(
      <AdminPageLayout
        activeItem="dashboard"
        breadcrumbs={[{ label: 'Admin zone', to: '/admin' }, { label: 'Home' }]}
      >
        <h1>Dashboard content</h1>
      </AdminPageLayout>,
      { initialPath: '/admin' }
    );

    expect(
      screen.getByRole('heading', { name: 'Dashboard content' })
    ).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(
      screen.getByRole('heading', { name: 'Dashboard content' })
    );
    expect(screen.getByText('Admin zone')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Pages.Admin.Navigation.Dashboard' })
    ).toHaveAttribute('aria-current', 'page');
    expect(
      screen.getByRole('link', { name: 'Pages.Admin.Navigation.Users' })
    ).not.toHaveAttribute('aria-current');
    expect(screen.getByText('Jana Kralova')).toBeInTheDocument();
    expect(screen.getByText('JK')).toBeInTheDocument();
  });

  it('collapses the sidebar from the header trigger', async () => {
    const { container } = await renderWithRouter(
      <AdminPageLayout activeItem="users" breadcrumbs={[{ label: 'Users' }]}>
        <p>Users content</p>
      </AdminPageLayout>,
      { initialPath: '/admin' }
    );

    const sidebar = container.querySelector('[data-state]');
    expect(sidebar).toHaveAttribute('data-state', 'expanded');
    fireEvent.click(
      screen.getAllByRole('button', { name: /Components.Sidebar.Toggle/ })[0]!
    );
    await waitFor(() =>
      expect(container.querySelector('[data-state]')).toHaveAttribute(
        'data-state',
        'collapsed'
      )
    );
    expect(screen.getByText('Users content')).toBeInTheDocument();
  });
});
