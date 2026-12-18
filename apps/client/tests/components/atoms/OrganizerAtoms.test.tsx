import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  revoke: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
  logout: vi.fn(),
  query: {
    loading: false,
    error: undefined as undefined | Error,
    data: undefined as
      | undefined
      | {
          currentSessions: Array<{
            id: string;
            deviceId: string;
            deviceName: string;
            current: boolean;
            createdAt: string;
            lastRefreshedAt: string;
            expiresAt: string;
            absoluteExpiresAt: string;
          }>;
        },
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: string) =>
      typeof fallback === 'string' ? fallback : key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ ...mocks.query, refetch: mocks.refetch }),
  useMutation: () => [mocks.revoke, { loading: false }],
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock('@/stores/auth/session-manager', () => ({
  getDeviceMetadata: () => ({ deviceId: 'this-device' }),
  logoutSession: mocks.logout,
}));

import { EmailVerifiedBadge } from '@/components/atoms/EmailVerifiedBadge';
import { Experimental } from '@/components/atoms/Experimental';
import { Testing } from '@/components/atoms/Testing';
import { DeviceSessions } from '@/components/organisms/DeviceSessions/DeviceSessions';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.query.loading = false;
  mocks.query.error = undefined;
  mocks.query.data = undefined;
});

describe('feature status atoms', () => {
  it('labels experimental and testing features with an icon and text', () => {
    const { container } = render(
      <>
        <Experimental />
        <Testing tooltipContent="Custom note" />
      </>
    );
    expect(screen.getByText('Experimental')).toBeInTheDocument();
    expect(screen.getByText('Testing')).toBeInTheDocument();
    expect(container.querySelectorAll('svg')).toHaveLength(2);
  });

  it('shows the email verified badge only when verified', () => {
    const { rerender } = render(<EmailVerifiedBadge verifiedAt={null} />);
    expect(screen.queryByLabelText('Verified email')).not.toBeInTheDocument();
    rerender(<EmailVerifiedBadge verifiedAt="2026-01-01" className="ml-1" />);
    expect(screen.getByLabelText('Verified email')).toBeInTheDocument();
  });
});

describe('DeviceSessions', () => {
  const session = (
    overrides: Partial<{
      deviceId: string;
      current: boolean;
      deviceName: string;
    }>
  ) => ({
    id: overrides.deviceId ?? 'other',
    deviceId: 'other',
    deviceName: 'Laptop',
    current: false,
    createdAt: '2026-01-01T10:00:00Z',
    lastRefreshedAt: '2026-01-02T10:00:00Z',
    expiresAt: '2026-02-01T10:00:00Z',
    absoluteExpiresAt: '2026-03-01T10:00:00Z',
    ...overrides,
  });

  it('shows loading and error states', () => {
    mocks.query.loading = true;
    mocks.query.error = new Error('x');
    render(<DeviceSessions />);
    expect(screen.getByRole('status')).toHaveTextContent('Sessions.Loading');
    expect(screen.getByRole('alert')).toHaveTextContent('Sessions.Error');
  });

  it('revokes another device and refetches', async () => {
    mocks.query.data = {
      currentSessions: [
        session({ deviceId: 'other', deviceName: 'Laptop' }),
        session({
          deviceId: 'this-device',
          deviceName: 'Phone',
          current: true,
        }),
      ],
    };
    mocks.revoke.mockResolvedValue({});
    render(<DeviceSessions />);
    expect(screen.getByRole('group', { name: 'Phone' })).toHaveTextContent(
      'Sessions.Current'
    );
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Sessions.Revoke' })[0]!
    );
    const confirm = await screen.findAllByRole('button', {
      name: 'Sessions.Revoke',
    });
    await act(async () => {
      fireEvent.click(confirm[confirm.length - 1]!);
    });
    await waitFor(() =>
      expect(mocks.revoke).toHaveBeenCalledWith({
        variables: { deviceId: 'other' },
      })
    );
    expect(mocks.refetch).toHaveBeenCalled();
  });

  it('logs out after revoking the current device and toasts on failure', async () => {
    mocks.query.data = {
      currentSessions: [
        session({
          deviceId: 'this-device',
          deviceName: 'Phone',
          current: true,
        }),
      ],
    };
    mocks.revoke
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('no'));
    render(<DeviceSessions />);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Sessions.Revoke' }));
      const buttons = await screen.findAllByRole('button', {
        name: 'Sessions.Revoke',
      });
      await act(async () => {
        fireEvent.click(buttons[buttons.length - 1]!);
      });
    }
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Sessions.Error' })
      )
    );
  });
});
