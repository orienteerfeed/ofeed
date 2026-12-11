import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  request: vi.fn(),
  refetch: vi.fn(),
  writeText: vi.fn(),
}));

vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ refetch: mocks.refetch }),
}));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({ request: mocks.request }),
}));
vi.mock('@/lib/api/endpoints', () => ({
  ENDPOINTS: {
    generateEventPassword: () => '/gen',
    revokeEventPassword: () => '/revoke',
  },
}));
vi.mock('@/components/organisms', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    CountdownTimer: () => <div data-testid="countdown" />,
  };
});

import { EventPasswordForm } from '@/pages/Event/Settings/EventPasswordForm';

const t = ((key: string) => key) as unknown as TFunction;

type Opts = {
  onSuccess: (r: unknown) => void;
  onError: (e: unknown) => void;
};

function renderForm(props: { password?: string; expiresAt?: string } = {}) {
  const onPasswordUpdate = vi.fn();
  render(
    <EventPasswordForm
      t={t}
      eventId="e1"
      onPasswordUpdate={onPasswordUpdate}
      {...props}
    />
  );
  return { onPasswordUpdate };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: mocks.writeText },
  });
});

describe('EventPasswordForm', () => {
  it('shows generate state without password', () => {
    renderForm();
    expect(
      screen.getByText('Pages.Event.Password.GeneratePassword')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Password.NoExpirationSet')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Event.Password.Revoke')
    ).not.toBeInTheDocument();
  });

  it('toggles visibility and copies the password', () => {
    renderForm({ password: 'secret', expiresAt: '2030-01-01T00:00:00Z' });
    const input = screen.getByDisplayValue('secret');
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByText('Show password').closest('button')!);
    expect(input).toHaveAttribute('type', 'text');

    fireEvent.click(
      screen.getByText('Pages.Event.Password.Copy').closest('button')!
    );
    expect(mocks.writeText).toHaveBeenCalledWith('secret');
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
    expect(screen.getByTestId('countdown')).toBeInTheDocument();
  });

  it('generates a password from a wrapped response', async () => {
    mocks.request.mockImplementation(async (_u: string, o: Opts) =>
      o.onSuccess({
        results: {
          data: { password: 'new-pw', expiresAt: '2030-01-01T00:00:00Z' },
        },
      })
    );
    const { onPasswordUpdate } = renderForm();

    fireEvent.click(screen.getByText('Pages.Event.Password.GeneratePassword'));

    await waitFor(() =>
      expect(onPasswordUpdate).toHaveBeenCalledWith('new-pw')
    );
    expect(mocks.refetch).toHaveBeenCalled();
    expect(screen.getByDisplayValue('new-pw')).toBeInTheDocument();
    expect(screen.getByTestId('countdown')).toBeInTheDocument();
  });

  it('lists validation errors returned by the API on generate', async () => {
    mocks.request.mockImplementation(async (_u: string, o: Opts) =>
      o.onError({ errors: [{ param: 'eventId', msg: 'invalid' }, {}] })
    );
    renderForm();

    fireEvent.click(screen.getByText('Pages.Event.Password.GeneratePassword'));

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'eventId: invalid' })
      )
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'unknown: Unknown error' })
    );
  });

  it('shows a plain error message on generate', async () => {
    mocks.request.mockImplementation(async (_u: string, o: Opts) =>
      o.onError({ message: 'nope' })
    );
    renderForm();
    fireEvent.click(screen.getByText('Pages.Event.Password.GeneratePassword'));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'nope', variant: 'error' })
      )
    );
  });

  it('handles a thrown network error', async () => {
    mocks.request.mockRejectedValue(new Error('offline'));
    renderForm();
    fireEvent.click(screen.getByText('Pages.Event.Password.GeneratePassword'));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Network error occurred' })
      )
    );
  });

  it('revokes the password and clears state', async () => {
    mocks.request.mockImplementation(async (_u: string, o: Opts) =>
      o.onSuccess({})
    );
    const { onPasswordUpdate } = renderForm({
      password: 'secret',
      expiresAt: '2030-01-01T00:00:00Z',
    });

    await act(async () => {
      fireEvent.click(screen.getByText('Pages.Event.Password.Revoke'));
    });

    await waitFor(() => expect(onPasswordUpdate).toHaveBeenCalledWith(''));
    expect(screen.queryByDisplayValue('secret')).not.toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Password.NoExpirationSet')
    ).toBeInTheDocument();
  });

  it('reports revoke errors in both shapes', async () => {
    mocks.request.mockImplementationOnce(async (_u: string, o: Opts) =>
      o.onError({ errors: [{ param: 'p', msg: 'm' }] })
    );
    mocks.request.mockImplementationOnce(async (_u: string, o: Opts) =>
      o.onError('weird')
    );
    renderForm({ password: 'secret' });

    fireEvent.click(screen.getByText('Pages.Event.Password.Revoke'));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'p: m' })
      )
    );
    await waitFor(() =>
      expect(
        screen.getByText('Pages.Event.Password.Revoke').closest('button')
      ).toBeEnabled()
    );
    fireEvent.click(screen.getByText('Pages.Event.Password.Revoke'));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Failed to revoke password' })
      )
    );
  });
});
