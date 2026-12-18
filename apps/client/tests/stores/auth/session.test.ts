import { afterEach, describe, expect, it, vi } from 'vitest';

const { bootstrapSession } = vi.hoisted(() => ({
  bootstrapSession: vi.fn<() => Promise<void>>(),
}));
vi.mock('@/stores/auth/session-manager', () => ({ bootstrapSession }));

import { useAuthStore } from '@/stores/auth/auth-store';
import { getSession } from '@/stores/auth/session';

afterEach(() => {
  useAuthStore.setState({ token: null, user: null });
});

describe('getSession', () => {
  it('waits for the session bootstrap and returns null when signed out', async () => {
    bootstrapSession.mockResolvedValue(undefined);
    await expect(getSession()).resolves.toBeNull();
    expect(bootstrapSession).toHaveBeenCalledTimes(1);
  });

  it('returns the bootstrapped user', async () => {
    const user = {
      id: 1,
      email: 'a@b.cz',
      firstname: 'A',
      lastname: 'B',
    };
    bootstrapSession.mockImplementation(async () => {
      useAuthStore.setState({ token: 'tok', user });
    });
    await expect(getSession()).resolves.toEqual({ user });
  });

  it('propagates bootstrap failures', async () => {
    bootstrapSession.mockRejectedValue(new Error('offline'));
    await expect(getSession()).rejects.toThrow('offline');
  });
});
