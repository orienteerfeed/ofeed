import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';

const state = vi.hoisted(() => ({
  useNotifications: vi.fn(),
  refetch: vi.fn(),
  inbox: vi.fn(),
}));

vi.mock('@/hooks/useNotifications', () => ({
  useNotifications: state.useNotifications,
}));
vi.mock('@/templates', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/molecules/NotificationInbox', () => ({
  NotificationInbox: (props: { variant?: string; retry: () => void }) => {
    state.inbox(props);
    return (
      <button type="button" onClick={props.retry}>
        inbox-{props.variant}
      </button>
    );
  },
}));

const { NotificationsPage } =
  await import('@/pages/Notifications/NotificationsPage');

beforeEach(() => {
  vi.clearAllMocks();
  state.refetch.mockResolvedValue(undefined);
});

describe('NotificationsPage', () => {
  it('renders the page inbox and paginates with cursors', () => {
    state.useNotifications.mockImplementation((after: string | null) => ({
      data: {
        notifications: [],
        unreadCount: 0,
        endCursor: after ? 'c2' : 'c1',
        hasNextPage: !after,
      },
      loading: false,
      error: undefined,
      refetch: state.refetch,
    }));
    render(<NotificationsPage />);
    expect(screen.getByText('inbox-page')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Notification pages' });
    const previous = screen.getByRole('button', { name: 'Previous' });
    const next = screen.getByRole('button', { name: 'Next' });
    expect(nav).toContainElement(next);
    expect(previous).toBeDisabled();
    fireEvent.click(next);
    expect(state.useNotifications).toHaveBeenLastCalledWith('c1');
    expect(next).toBeDisabled();
    fireEvent.click(previous);
    expect(state.useNotifications).toHaveBeenLastCalledWith(null);
  });

  it('retries loading through the inbox', () => {
    state.useNotifications.mockReturnValue({
      data: undefined,
      loading: false,
      error: new Error('x'),
      refetch: state.refetch,
    });
    render(<NotificationsPage />);
    fireEvent.click(screen.getByText('inbox-page'));
    expect(state.refetch).toHaveBeenCalled();
    expect(state.inbox).toHaveBeenLastCalledWith(
      expect.objectContaining({ failed: true })
    );
  });
});
