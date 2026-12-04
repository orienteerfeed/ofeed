import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  useAuthStore,
  useIsAuthenticated,
  useSignin,
  useSignout,
  useToken,
  useUser,
} from '@/stores/auth';
import type { User } from '@/types/user';

const user: User = {
  id: 3,
  email: 'runner@example.test',
  firstname: 'Test',
  lastname: 'Runner',
  role: 'USER',
};

afterEach(() => {
  useAuthStore.setState({ token: null, user: null });
});

describe('auth store', () => {
  it('signs in and reports authentication and roles', () => {
    const store = useAuthStore.getState();
    expect(store.isAuthenticated()).toBe(false);
    expect(store.hasRole('USER')).toBe(false);

    store.signin({ token: 'tok', user });

    const next = useAuthStore.getState();
    expect(next.token).toBe('tok');
    expect(next.isAuthenticated()).toBe(true);
    expect(next.hasRole('USER')).toBe(true);
    expect(next.hasRole('ADMIN')).toBe(false);
  });

  it('requires a token, user id and email to count as authenticated', () => {
    useAuthStore.setState({ token: 'tok', user: { ...user, email: '' } });
    expect(useAuthStore.getState().isAuthenticated()).toBe(false);
    useAuthStore.setState({ token: null, user });
    expect(useAuthStore.getState().isAuthenticated()).toBe(false);
  });

  it('signs out and broadcasts a window event', () => {
    const listener = vi.fn();
    window.addEventListener('ofeed-signout', listener);
    try {
      useAuthStore.getState().signin({ token: 'tok', user });
      useAuthStore.getState().signout();
      expect(useAuthStore.getState().token).toBeNull();
      expect(useAuthStore.getState().user).toBeNull();
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('ofeed-signout', listener);
    }
  });

  it('exposes selector hooks that follow the store', () => {
    const { result } = renderHook(() => ({
      token: useToken(),
      user: useUser(),
      authenticated: useIsAuthenticated(),
      signin: useSignin(),
      signout: useSignout(),
    }));
    expect(result.current.authenticated).toBe(false);

    act(() => result.current.signin({ token: 'tok', user }));
    expect(result.current).toMatchObject({
      token: 'tok',
      user,
      authenticated: true,
    });

    act(() => result.current.signout());
    expect(result.current.authenticated).toBe(false);
  });
});
