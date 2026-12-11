import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adminEvent, adminUser } from './admin-test-support';

const mocks = vi.hoisted(() => ({
  users: vi.fn(),
  events: vi.fn(),
  setActive: vi.fn(),
  remove: vi.fn(),
  verify: vi.fn(),
  invalidate: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates', async () => ({
  AdminPageLayout: (await import('./admin-test-support')).AdminPageLayoutStub,
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: (await import('./admin-test-support')).LinkStub,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@/components/organisms', async importOriginal => {
  const support = await import('./admin-test-support');
  return {
    ...(await importOriginal<typeof import('@/components/organisms')>()),
    AdminUsersTableHeader: support.UsersHeaderStub,
    AdminEventsTableHeader: support.EventsHeaderStub,
    AppRowsPerPage: support.RowsPerPageStub,
  };
});
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onSelect,
    disabled,
  }: {
    children: ReactNode;
    onSelect?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={() => onSelect?.()}>
      {children}
    </button>
  ),
  DropdownMenuSeparator: () => null,
}));
vi.mock('@/pages/Admin/admin.hooks', () => ({
  useAdminUsersQuery: mocks.users,
  useAdminEventsQuery: mocks.events,
  useAdminUserActiveMutation: () => ({ mutateAsync: mocks.setActive }),
  useAdminUserDeleteMutation: () => ({ mutateAsync: mocks.remove }),
  useAdminUserRequestVerificationMutation: () => ({
    mutateAsync: mocks.verify,
  }),
}));

import { AdminUsersPage } from '@/pages/Admin/AdminUsersPage';

const users = [
  adminUser(),
  adminUser({
    id: 3,
    firstname: 'Adam',
    lastname: 'Zeleny',
    email: 'adam@example.test',
    role: 'USER',
    active: false,
    organisation: null,
    emailVerifiedAt: null,
  }),
  adminUser({ id: 1, firstname: 'Me', lastname: 'Myself', email: 'me@x.test' }),
];

beforeEach(() => {
  mocks.users.mockReturnValue({
    data: { total: 3, items: users },
    isLoading: false,
    error: null,
  });
  mocks.events.mockImplementation(({ enabled }: { enabled: boolean }) => ({
    data: enabled
      ? {
          total: 2,
          items: [
            adminEvent(),
            adminEvent({
              id: 'evt-2',
              name: 'Autumn Sprint',
              organizer: null,
              published: false,
              ranking: false,
            }),
          ],
        }
      : undefined,
    isLoading: false,
    error: null,
  }));
  mocks.setActive.mockResolvedValue({ user: users[1] });
  mocks.remove.mockResolvedValue({ user: users[1] });
  mocks.verify.mockResolvedValue({});
});
afterEach(() => vi.clearAllMocks());

const userNames = () =>
  screen
    .getAllByRole('button', { name: /Jana Kralova|Adam Zeleny|Me Myself/ })
    .map(button => button.textContent);

describe('AdminUsersPage', () => {
  it('lists users and applies sort, filters and paging', () => {
    render(<AdminUsersPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pages.Admin.Users.Title' })
    ).toBeInTheDocument();
    expect(screen.getByText('Pages.Admin.Table.Inactive')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'sort users by name' }));
    expect(userNames()).toEqual(['Jana Kralova', 'Me Myself', 'Adam Zeleny']);
    fireEvent.click(screen.getByRole('button', { name: 'sort users by name' }));
    expect(userNames()).toEqual(['Adam Zeleny', 'Me Myself', 'Jana Kralova']);
    fireEvent.click(
      screen.getByRole('button', { name: 'sort users by created' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'rows 50' }));
    expect(mocks.users).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 50, page: 1 })
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'filter users by flags' })
    );
    expect(mocks.users).toHaveBeenLastCalledWith(
      expect.objectContaining({
        role: 'ADMIN',
        active: 'true',
        emailVerified: 'true',
        createdFrom: expect.any(String),
        createdTo: expect.any(String),
      })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'filter users by text' })
    );
    expect(userNames()).toEqual(['Jana Kralova']);
    fireEvent.click(
      screen.getByRole('button', { name: 'filter users to nothing' })
    );
    expect(screen.getByText('Pages.Admin.Table.Empty')).toBeInTheDocument();
  });

  it('deactivates, activates, deletes and requests verification', async () => {
    render(<AdminUsersPage />);

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.Users.Actions.Deactivate',
      })[0]!
    );
    expect(
      await screen.findByText('Pages.Admin.Users.Confirm.DeactivateTitle')
    ).toBeInTheDocument();
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Users.Actions.Deactivate',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.setActive).toHaveBeenCalledWith({
        userId: 2,
        active: false,
      })
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Admin.Users.Actions.Activate' })
    );
    expect(
      await screen.findByText('Pages.Admin.Users.Confirm.ActivateTitle')
    ).toBeInTheDocument();
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Users.Actions.Activate',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.setActive).toHaveBeenCalledWith({ userId: 3, active: true })
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.Users.Actions.RequestVerification',
      })
    );
    await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith(3));

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.Users.Actions.Delete',
      })[0]!
    );
    expect(
      await screen.findByText('Pages.Admin.Users.Confirm.DeleteTitle')
    ).toBeInTheDocument();
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Users.Actions.Delete',
        })
        .at(-1)!
    );
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(2));
    await waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['admin'] })
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'success' })
    );
  });

  it('reports mutation failures', async () => {
    mocks.setActive.mockRejectedValue(new Error('nope'));
    mocks.remove.mockRejectedValue('bad');
    mocks.verify.mockRejectedValue(new Error('mail down'));
    render(<AdminUsersPage />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Admin.Users.Actions.Activate' })
    );
    await screen.findByText('Pages.Admin.Users.Confirm.ActivateTitle');
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Users.Actions.Activate',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Admin.Users.Toast.ActivateErrorTitle',
          description: 'nope',
        })
      )
    );
    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.Users.Actions.Deactivate',
      })[0]!
    );
    await screen.findByText('Pages.Admin.Users.Confirm.DeactivateTitle');
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Users.Actions.Deactivate',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Admin.Users.Toast.DeactivateErrorTitle',
        })
      )
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.Users.Actions.RequestVerification',
      })
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'mail down' })
      )
    );

    fireEvent.click(
      screen.getAllByRole('button', {
        name: 'Pages.Admin.Users.Actions.Delete',
      })[0]!
    );
    await screen.findByText('Pages.Admin.Users.Confirm.DeleteTitle');
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Users.Actions.Delete',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Admin.Users.Toast.DeleteErrorTitle',
          description: 'Pages.Admin.Users.Toast.UnknownError',
        })
      )
    );
  });

  it('opens the events dialog for a user and filters it', async () => {
    render(<AdminUsersPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Jana Kralova' }));

    expect(
      await screen.findByText('Pages.Admin.Users.EventsDialog.Title')
    ).toBeInTheDocument();
    expect(mocks.events).toHaveBeenLastCalledWith(
      expect.objectContaining({ authorId: 2, enabled: true })
    );
    expect(screen.getByRole('link', { name: 'Sprint Cup' })).toHaveAttribute(
      'href',
      '/events/evt-1'
    );
    expect(screen.getByRole('link', { name: 'Autumn Sprint' })).toBeVisible();

    const dialog = screen.getByRole('dialog');
    const inDialog = (name: string) =>
      Array.from(dialog.querySelectorAll('button')).find(
        button => button.textContent === name
      )!;
    fireEvent.click(inDialog('sort events by name'));
    fireEvent.click(inDialog('sort events by name'));
    fireEvent.click(inDialog('sort events by date'));
    fireEvent.click(inDialog('rows 50'));
    fireEvent.click(inDialog('filter events by flags'));
    fireEvent.click(inDialog('filter events by text'));
    expect(screen.queryByRole('link', { name: 'Autumn Sprint' })).toBeNull();
    fireEvent.click(inDialog('filter events to nothing'));
    expect(
      screen.getByText('Pages.Admin.Users.EventsDialog.Empty')
    ).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });
});
