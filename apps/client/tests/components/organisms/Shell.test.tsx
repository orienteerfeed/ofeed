import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../utils/router';

const auth = vi.hoisted(() => ({
  loggedIn: false,
  user: null as null | {
    firstname: string;
    lastname: string;
    club?: string;
    organisation?: string;
    role?: string;
  },
}));
const signOut = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'cs', resolvedLanguage: 'cs' },
  }),
}));
vi.mock('@/hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('@/stores/auth/auth-store', () => ({
  useIsAuthenticated: () => auth.loggedIn,
  useUser: () => auth.user,
}));
vi.mock('../../../src/components/molecules', () => ({
  CartButton: () => <button type="button">cart</button>,
  EventSearchDialog: ({ trigger }: { trigger?: string }) => (
    <button type="button">search-{trigger ?? 'icon'}</button>
  ),
  LanguageSelector: () => null,
  NotificationBell: () => <button type="button">bell</button>,
  ThemeToggleButton: () => null,
  UserMenu: ({ user }: { user: { initials: string } }) => (
    <span>menu-{user.initials}</span>
  ),
}));

const { BottomNav } =
  await import('../../../src/components/organisms/BottomNav');
const { Navbar, getInitials } =
  await import('../../../src/components/organisms/Navbar');

const t = ((key: string) => key) as never;

describe('BottomNav', () => {
  beforeEach(() => {
    auth.loggedIn = false;
    auth.user = null;
  });

  it('shows events, about and sign in for anonymous users', async () => {
    await renderWithRouter(<BottomNav />);
    const nav = screen.getByRole('navigation', {
      name: 'Organisms.BottomNav.Label',
    });
    const links = within(nav).getAllByRole('link');
    expect(links.map(l => l.getAttribute('href'))).toEqual([
      '/',
      '/about',
      '/auth/signin',
    ]);
    expect(
      within(nav).getByText('Organisms.BottomNav.Events').closest('a')
    ).toHaveAttribute('aria-current', 'page');
  });

  it('shows account sections for signed-in users and marks the active one', async () => {
    auth.loggedIn = true;
    await renderWithRouter(<BottomNav />, { initialPath: '/profile' });
    const nav = screen.getByRole('navigation');
    expect(
      within(nav)
        .getAllByRole('link')
        .map(l => l.getAttribute('href'))
    ).toEqual(['/', '/my-events', '/notifications', '/profile']);
    expect(
      within(nav).getByText('Organisms.BottomNav.Profile').closest('a')
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(nav).getByText('Organisms.BottomNav.Events').closest('a')
    ).not.toHaveAttribute('aria-current');
  });
});

describe('Navbar', () => {
  const links = [
    { path: '/', label: 'Events' },
    { path: '/about', label: 'About' },
    { path: 'https://docs.test', label: 'Docs', external: true },
  ];

  beforeEach(() => {
    auth.loggedIn = false;
    auth.user = null;
  });

  it('renders logo, navigation, search field and sign in', async () => {
    await renderWithRouter(<Navbar navLinks={links} t={t} />);
    expect(
      screen.getByRole('link', { name: 'Organisms.Navbar.Home' })
    ).toHaveAttribute('href', '/');
    const nav = screen.getAllByRole('navigation', {
      name: 'Organisms.Navbar.MainNavigation',
    })[0]!;
    const docs = within(nav).getByRole('link', { name: /Docs/ });
    expect(docs).toHaveAttribute('target', '_blank');
    expect(docs).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('search-field')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Organisms.Navbar.SignIn' })
    ).toHaveAttribute('href', '/auth/signin');
    expect(screen.queryByText('bell')).toBeNull();
  });

  it('shows notifications and the user menu when signed in', async () => {
    auth.loggedIn = true;
    auth.user = { firstname: 'Jan', lastname: 'Novák', club: 'SK Brno' };
    await renderWithRouter(<Navbar navLinks={links} t={t} />);
    expect(screen.getByText('bell')).toBeInTheDocument();
    expect(screen.getByText('menu-JN')).toBeInTheDocument();
  });

  it.each([
    ['ADMIN', true],
    ['USER', false],
  ])(
    'offers account actions in the mobile menu for role %s',
    async (role, isAdmin) => {
      signOut.mockClear();
      auth.loggedIn = true;
      auth.user = { firstname: 'Jan', lastname: 'Novák', role };
      await renderWithRouter(<Navbar navLinks={links} t={t} />);

      fireEvent.click(
        screen.getByRole('button', { name: 'Organisms.Navbar.Menu' })
      );
      const menu = within(screen.getByRole('dialog'));

      const adminLink = menu.queryByRole('link', {
        name: 'Organisms.Navbar.AdminZone',
      });
      if (isAdmin) expect(adminLink).toHaveAttribute('href', '/admin');
      else expect(adminLink).toBeNull();
      expect(
        menu.getByRole('link', { name: 'Organisms.Navbar.ReportIssue' })
      ).toBeInTheDocument();

      fireEvent.click(
        menu.getByRole('button', { name: 'Organisms.Navbar.LogOut' })
      );
      expect(signOut).toHaveBeenCalledOnce();
    }
  );

  it('builds initials from multi-word names', () => {
    expect(getInitials('Jan Karel', 'Novák')).toBe('JK');
    expect(getInitials(undefined, null, '  ')).toBe('');
    expect(getInitials('eva', 'svobodová')).toBe('ES');
  });
});
