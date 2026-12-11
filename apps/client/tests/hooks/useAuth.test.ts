import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useAuth, useAuthForRequest } from '@/hooks/useAuth';
import * as hooks from '@/hooks';
import { useAuthStore } from '@/stores/auth';
import type { User } from '@/types/user';

const admin: User = {
  id: 1,
  email: 'admin@example.test',
  firstname: 'Ada',
  lastname: 'Admin',
  role: 'ADMIN',
};

afterEach(() => {
  useAuthStore.setState({ token: null, user: null });
});

describe('useAuth', () => {
  it('reports anonymous state', () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.user).toBeNull();
    expect(result.current.isAdmin()).toBe(false);
    expect(result.current.hasRole('USER')).toBe(false);
  });

  it('signs in and out through the store', () => {
    const { result } = renderHook(() => useAuth());
    act(() => result.current.signin({ token: 'tok', user: admin }));
    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.token).toBe('tok');
    expect(result.current.isAdmin()).toBe(true);
    expect(result.current.hasRole('ADMIN')).toBe(true);

    act(() => result.current.signout());
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('keeps a stable object while state is unchanged', () => {
    const { result, rerender } = renderHook(() => useAuth());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe('useAuthForRequest', () => {
  it('exposes the token and a logout action', () => {
    useAuthStore.setState({ token: 'tok', user: admin });
    const { result } = renderHook(() => useAuthForRequest());
    expect(result.current.token).toBe('tok');
    act(() => result.current.logout());
    expect(useAuthStore.getState().token).toBeNull();
  });
});

describe('hooks barrel', () => {
  it('re-exports the public hooks', () => {
    expect(hooks.useAuth).toBe(useAuth);
    expect(typeof hooks.useApi).toBe('function');
    expect(typeof hooks.useRequest).toBe('function');
    expect(typeof hooks.useConfirmDialog).toBe('function');
    expect(typeof hooks.useEvent).toBe('function');
    expect(typeof hooks.useNotifications).toBe('function');
  });
});
