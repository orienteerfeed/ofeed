import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { DocumentNode } from 'graphql';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';

const state = vi.hoisted(() => ({
  toast: vi.fn(),
  signin: vi.fn(),
  signout: vi.fn(),
  navigate: vi.fn(),
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  cards: [] as unknown[],
  cardsError: undefined as undefined | Error,
  verifiedAt: null as string | null,
  user: null as null | Record<string, unknown>,
}));

const opName = (doc: DocumentNode) => {
  const def = doc.definitions[0] as { name?: { value: string } };
  return def.name?.value ?? '';
};

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: DocumentNode) => {
    const name = opName(doc);
    if (name === 'ProfileCards') {
      return {
        data: {
          sports: [
            { id: 1, name: 'Orienteering' },
            { id: 2, name: 'MTBO' },
          ],
          currentUserCards: state.cards,
        },
        loading: false,
        error: state.cardsError,
        refetch: vi.fn().mockResolvedValue({}),
      };
    }
    return {
      data: { currentUser: { emailVerifiedAt: state.verifiedAt } },
      refetch: vi.fn().mockResolvedValue({}),
    };
  },
  useMutation: (doc: DocumentNode) => {
    const name = opName(doc);
    state.mutations[name] ??= vi.fn().mockResolvedValue({ data: {} });
    return [state.mutations[name], { loading: false }];
  },
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => state.navigate,
}));
vi.mock('@/templates', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('../../../src/hooks', () => ({
  useAuth: () => ({
    token: state.user ? 'tok' : null,
    user: state.user,
    signin: state.signin,
    signout: state.signout,
  }),
}));
vi.mock('../../../src/utils', () => ({ toast: state.toast }));
vi.mock('@/components/organisms/DeviceSessions/DeviceSessions', () => ({
  DeviceSessions: () => <p>device-sessions</p>,
}));
vi.mock('@/components/organisms/LinkedAccounts', () => ({
  LinkedAccounts: () => <p>linked-accounts</p>,
}));
vi.mock('@/pages/Profile/AthleteFollows', () => ({
  AthleteFollows: () => <p>athlete-follows</p>,
}));
vi.mock('@/pages/Profile/ConnectedApplications', () => ({
  ConnectedApplications: () => <p>connected-applications</p>,
}));
vi.mock('@/pages/Profile/OAuth2CredentialsForm', () => ({
  OAuth2CredentialsCard: () => <p>oauth2</p>,
}));
vi.mock('@/pages/Profile/ProfileRegistrations', () => ({
  useProfileRegistrations: () => ({
    data: { currentUserRegistrations: { registrations: [{ id: 1 }] } },
    loading: false,
    error: undefined,
    refetch: vi.fn(),
  }),
  ProfileRegistrations: () => <p>registrations</p>,
  VerifiedIdentityBadge: () => <span>verified-identity</span>,
}));

const { ProfilePage } = await import('@/pages/Profile/ProfilePage');

const user = {
  id: 1,
  firstname: 'Jan',
  lastname: 'Novák',
  email: 'novak@priklad.cz',
  role: 'USER',
  organisation: 'SK Brno',
  emergencyContact: null,
};
const card = {
  id: 5,
  sportId: 1,
  cardNumber: '8123456',
  type: 'SPORTIDENT',
  isDefault: true,
  sport: { id: 1, name: 'Orienteering' },
};
const secondCard = {
  ...card,
  id: 6,
  cardNumber: '7654321',
  isDefault: false,
  sportId: 2,
  sport: { id: 2, name: 'MTBO' },
};

const render = () =>
  renderWithRouter(<ProfilePage />, { initialPath: '/profile' });

const openTab = (name: string) => {
  const tab = screen.getByRole('tab', { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.keyDown(tab, { key: 'Enter' });
  fireEvent.focus(tab);
};

beforeEach(() => {
  vi.clearAllMocks();
  state.mutations = {};
  state.cards = [card, secondCard];
  state.cardsError = undefined;
  state.verifiedAt = '2026-01-01T00:00:00Z';
  state.user = { ...user };
});

describe('ProfilePage layout', () => {
  it('shows a loading state without a user', async () => {
    state.user = null;
    await render();
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('renders the identity header, verified badge and all sections', async () => {
    await render();
    expect(
      screen.getByRole('heading', { level: 1, name: /Jan Novák/ })
    ).toBeVisible();
    expect(screen.getByText('verified-identity')).toBeInTheDocument();
    expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
    const nav = screen.getByRole('tablist', { name: 'Profile sections' });
    expect(
      within(nav)
        .getAllByRole('tab')
        .map(tab => tab.textContent)
    ).toEqual([
      'Profile',
      'Following',
      'Integrations',
      'AI assistants',
      'Security',
    ]);
    expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute(
      'href',
      '/notifications'
    );
  });

  it('switches between sections', async () => {
    await render();
    openTab('Security');
    expect(await screen.findByText('device-sessions')).toBeInTheDocument();
    expect(screen.getByText('linked-accounts')).toBeInTheDocument();
    openTab('Integrations');
    expect(await screen.findByText('oauth2')).toBeInTheDocument();
    openTab('Following');
    expect(await screen.findByText('athlete-follows')).toBeInTheDocument();
    openTab('AI assistants');
    expect(
      await screen.findByText('connected-applications')
    ).toBeInTheDocument();
  });

  it('opens the section named in ?tab= (connector docs deep link)', async () => {
    window.history.replaceState(null, '', '/profile?tab=assistants');
    try {
      await render();
      expect(
        await screen.findByText('connected-applications')
      ).toBeInTheDocument();
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });
});

describe('ProfilePage personal info', () => {
  it('edits and saves the profile', async () => {
    state.mutations.UpdateCurrentUser = vi.fn().mockResolvedValue({
      data: { updateCurrentUser: { ...user, firstname: 'Honza' } },
    });
    await render();
    const first = screen.getByLabelText('First name');
    expect(first).toBeDisabled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Update' })[0]!);
    fireEvent.change(first, { target: { value: 'Honza' } });
    fireEvent.change(screen.getByLabelText('Emergency contact'), {
      target: { value: '+420 777 123 456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(state.mutations.UpdateCurrentUser).toHaveBeenCalled()
    );
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
  });

  it('reports a failed save and cancels editing', async () => {
    state.mutations.UpdateCurrentUser = vi
      .fn()
      .mockRejectedValue(new Error('nope'));
    await render();
    fireEvent.click(screen.getAllByRole('button', { name: 'Update' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('First name')).toBeDisabled();
  });

  it('offers to resend the verification e-mail when unverified', async () => {
    state.verifiedAt = null;
    state.mutations.ResendEmailVerification = vi.fn().mockResolvedValue({
      data: { resendEmailVerification: { success: true } },
    });
    await render();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('not yet verified');
    fireEvent.click(
      within(status).getByRole('button', { name: /Resend verification/ })
    );
    await waitFor(() =>
      expect(state.mutations.ResendEmailVerification).toHaveBeenCalled()
    );
  });
});

describe('ProfilePage cards', () => {
  it('lists cards with the default badge and actions', async () => {
    await render();
    expect(screen.getByText('8123456')).toBeInTheDocument();
    expect(screen.getByText('Default for this sport')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Make default' })
    ).toBeInTheDocument();
  });

  it('toggles the add-card form and creates a card', async () => {
    state.mutations.CreateUserCard = vi.fn().mockResolvedValue({
      data: { createUserCard: { id: 9 } },
    });
    await render();
    const add = screen.getByRole('button', { name: 'Add card' });
    expect(add).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Card number')).toBeNull();
    fireEvent.click(add);
    expect(add).toHaveAttribute('aria-expanded', 'true');
    fireEvent.change(screen.getByLabelText('Card number'), {
      target: { value: '1234567' },
    });
    fireEvent.click(screen.getByLabelText('Set as default for this sport'));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() =>
      expect(state.mutations.CreateUserCard).toHaveBeenCalled()
    );
  });

  it('shows the add form directly when no card exists', async () => {
    state.cards = [];
    await render();
    expect(
      screen.getByText('No cards saved yet. Add your first card.')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Card number')).toBeInTheDocument();
  });

  it('sets a default, edits and deletes cards', async () => {
    state.mutations.SetDefaultUserCard = vi.fn().mockResolvedValue({
      data: {},
    });
    state.mutations.UpdateUserCard = vi.fn().mockResolvedValue({ data: {} });
    state.mutations.DeleteUserCard = vi.fn().mockResolvedValue({ data: {} });
    await render();
    fireEvent.click(screen.getByRole('button', { name: 'Make default' }));
    await waitFor(() =>
      expect(state.mutations.SetDefaultUserCard).toHaveBeenCalledWith(
        expect.objectContaining({ variables: { id: 6 } })
      )
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Update' })[2]!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Card number'), {
      target: { value: '7000000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));
    await waitFor(() =>
      expect(state.mutations.UpdateUserCard).toHaveBeenCalled()
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(state.mutations.DeleteUserCard).toHaveBeenCalled()
    );
  });

  it('reports a card loading error', async () => {
    state.cardsError = new Error('cards down');
    await render();
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'cards down' })
      )
    );
  });
});

describe('ProfilePage security', () => {
  it('changes the password', async () => {
    state.mutations.ChangeCurrentUserPassword = vi.fn().mockResolvedValue({
      data: { changeCurrentUserPassword: { success: true } },
    });
    await render();
    openTab('Security');
    expect(
      await screen.findByText('Your email address is verified.')
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'oldpassword' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'NewPassword1!' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'NewPassword1!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() =>
      expect(state.mutations.ChangeCurrentUserPassword).toHaveBeenCalled()
    );
  });

  it('maps an incorrect current password to the field', async () => {
    state.mutations.ChangeCurrentUserPassword = vi
      .fn()
      .mockRejectedValue(new Error('Current password is incorrect'));
    await render();
    openTab('Security');
    fireEvent.change(await screen.findByLabelText('Current password'), {
      target: { value: 'wrong' },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'NewPassword1!' },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'NewPassword1!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(
      (await screen.findAllByText('Current password is incorrect.')).length
    ).toBeGreaterThan(0);
  });

  it('deletes the account after confirmation', async () => {
    state.mutations.DeleteCurrentAccount = vi.fn().mockResolvedValue({
      data: { deleteCurrentAccount: { success: true } },
    });
    await render();
    openTab('Security');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete my account' })
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Current password'), {
      target: { value: 'secret' },
    });
    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole('button', {
          name: 'Permanently delete account',
        })
      );
    });
    await waitFor(() => expect(state.signout).toHaveBeenCalled());
    expect(state.navigate).toHaveBeenCalledWith({ to: '/' });
  });
});

describe('ProfilePage error paths', () => {
  const fillPassword = (current: string, next: string, confirm: string) => {
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: current },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: next },
    });
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: confirm },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
  };

  it('validates the password form before submitting', async () => {
    state.mutations.ChangeCurrentUserPassword = vi.fn();
    await render();
    openTab('Security');
    await screen.findByLabelText('Current password');
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(
      await screen.findByText('Current password is required')
    ).toBeInTheDocument();
    fillPassword('old', 'short', 'other');
    expect(
      (await screen.findAllByText(/at least 8|do not match/)).length
    ).toBeGreaterThan(0);
    expect(state.mutations.ChangeCurrentUserPassword).not.toHaveBeenCalled();
  });

  it.each([
    [
      {
        graphQLErrors: [
          { message: 'New password must be different from current password' },
        ],
      },
      'New password must be different from current password.',
    ],
    [new Error('Passwords do not match'), 'Passwords do not match'],
    [new Error('Something odd'), 'Something odd'],
  ])('maps password mutation error %#', async (error, message) => {
    state.mutations.ChangeCurrentUserPassword = vi
      .fn()
      .mockRejectedValue(error);
    await render();
    openTab('Security');
    await screen.findByLabelText('Current password');
    fillPassword('oldpassword', 'NewPassword1!', 'NewPassword1!');
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
    expect(
      state.toast.mock.calls.some(([arg]) =>
        JSON.stringify(arg).includes(message)
      ) || screen.queryAllByText(message).length > 0
    ).toBe(true);
  });

  it('reports failed verification resends and account deletion', async () => {
    state.verifiedAt = null;
    state.mutations.ResendEmailVerification = vi
      .fn()
      .mockRejectedValue(new Error('mail down'));
    state.mutations.DeleteCurrentAccount = vi
      .fn()
      .mockRejectedValue(new Error('Current password is incorrect'));
    await render();
    fireEvent.click(
      within(screen.getByRole('status')).getByRole('button', {
        name: /Resend verification/,
      })
    );
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
    openTab('Security');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete my account' })
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Current password'), {
      target: { value: 'bad' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'Permanently delete account',
      })
    );
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Current password is incorrect.',
        })
      )
    );
    expect(state.signout).not.toHaveBeenCalled();
  });

  it('reports failed card mutations', async () => {
    const fail = () => vi.fn().mockRejectedValue(new Error('card fail'));
    state.mutations.CreateUserCard = fail();
    state.mutations.UpdateUserCard = fail();
    state.mutations.SetDefaultUserCard = fail();
    state.mutations.DeleteUserCard = fail();
    await render();

    fireEvent.click(screen.getByRole('button', { name: 'Add card' }));
    fireEvent.change(screen.getByLabelText('Card number'), {
      target: { value: '1234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Make default' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getAllByRole('button', { name: 'Update' })[2]!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByLabelText('Set as default for this sport')
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledTimes(3));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledTimes(4));
  });
});
