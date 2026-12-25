import { deriveConnectionIndicator, summarizeOutbox } from '@repo/event-core';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key}:${options.count}`,
  }),
}));

import { ConnectionIndicator } from '@/components/molecules';

const base = {
  networkAvailable: true,
  cloud: 'reachable' as const,
  edge: 'not-configured' as const,
  authorization: 'valid' as const,
  storage: 'ok' as const,
  sync: summarizeOutbox([]),
  syncInProgress: false,
  lastSyncError: null,
};

describe('ConnectionIndicator', () => {
  it('shows synchronized only without pending work', () => {
    render(<ConnectionIndicator indicator={deriveConnectionIndicator(base)} />);
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('data-state', 'ONLINE_SYNCED');
    expect(status).toHaveTextContent('Connectivity.Synced');
  });

  it('shows offline with pending count and a retry action', () => {
    const onRetry = vi.fn();
    const indicator = deriveConnectionIndicator({
      ...base,
      networkAvailable: false,
      cloud: 'unreachable',
      sync: { ...base.sync, pending: 3 },
    });
    render(<ConnectionIndicator indicator={indicator} onRetry={onRetry} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Connectivity.Offline'
    );
    expect(screen.getByText('Connectivity.PendingCount:3')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Connectivity.RetryNow' })
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('puts storage failures above everything else and hides retry on expired sign-in', () => {
    const { rerender } = render(
      <ConnectionIndicator
        indicator={deriveConnectionIndicator({
          ...base,
          storage: 'quota-exceeded',
          sync: { ...base.sync, pending: 1, conflicts: 2 },
        })}
        onRetry={vi.fn()}
      />
    );
    expect(screen.getByRole('status')).toHaveAttribute(
      'data-state',
      'STORAGE_FAILURE'
    );
    expect(
      screen.getByText('Connectivity.ConflictCount:2')
    ).toBeInTheDocument();
    rerender(
      <ConnectionIndicator
        indicator={deriveConnectionIndicator({
          ...base,
          authorization: 'expired',
          sync: { ...base.sync, pending: 1 },
        })}
        onRetry={vi.fn()}
      />
    );
    expect(screen.getByRole('status')).toHaveAttribute(
      'data-state',
      'AUTH_EXPIRED'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
