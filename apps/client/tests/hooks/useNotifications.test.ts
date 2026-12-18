import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type QueryOptions = {
  variables: { first: number; after: string | null };
  skip: boolean;
  skipPollAttempt: () => boolean;
};
type SubscriptionOptions = { skip: boolean; onData: () => void };
type MutationOptions = {
  refetchQueries: string[];
  awaitRefetchQueries: boolean;
};

const apollo = vi.hoisted(() => ({
  refetch: vi.fn<() => Promise<unknown>>(),
  queryData: undefined as unknown,
  queryOptions: [] as QueryOptions[],
  subscriptionOptions: [] as SubscriptionOptions[],
  mutationOptions: [] as MutationOptions[],
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (_query: unknown, options: QueryOptions) => {
    apollo.queryOptions.push(options);
    return { data: apollo.queryData, loading: false, refetch: apollo.refetch };
  },
  useSubscription: (_query: unknown, options: SubscriptionOptions) => {
    apollo.subscriptionOptions.push(options);
    return {};
  },
  useMutation: (_mutation: unknown, options: MutationOptions) => {
    apollo.mutationOptions.push(options);
    return [vi.fn(), {}];
  },
}));

import {
  useMarkAllAsRead,
  useMarkAsRead,
  useNotifications,
} from '@/hooks/useNotifications';
import { useAuthStore } from '@/stores/auth';

const page = {
  notifications: [],
  unreadCount: 3,
  endCursor: null,
  hasNextPage: false,
};

function signIn() {
  useAuthStore.setState({
    token: 'tok',
    user: { id: 1, email: 'a@b.cz', firstname: 'A', lastname: 'B' },
  });
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

beforeEach(() => {
  apollo.refetch.mockResolvedValue({});
  apollo.queryData = { myNotifications: page };
  apollo.queryOptions = [];
  apollo.subscriptionOptions = [];
  apollo.mutationOptions = [];
  setHidden(false);
});

afterEach(() => {
  useAuthStore.setState({ token: null, user: null });
  setHidden(false);
});

describe('useNotifications', () => {
  it('skips the query and subscription for anonymous users', () => {
    const { result } = renderHook(() => useNotifications());
    expect(apollo.queryOptions.at(-1)?.skip).toBe(true);
    expect(apollo.subscriptionOptions.at(-1)?.skip).toBe(true);
    expect(result.current.data).toBeUndefined();

    window.dispatchEvent(new Event('focus'));
    expect(apollo.refetch).not.toHaveBeenCalled();
  });

  it('returns the notification page for signed-in users', () => {
    signIn();
    const { result } = renderHook(() => useNotifications('cursor-1'));
    expect(apollo.queryOptions.at(-1)?.variables).toEqual({
      first: 20,
      after: 'cursor-1',
    });
    expect(result.current.data).toEqual(page);
  });

  it('refetches when the subscription pushes a change', () => {
    signIn();
    renderHook(() => useNotifications());
    apollo.subscriptionOptions.at(-1)?.onData();
    expect(apollo.refetch).toHaveBeenCalledTimes(1);
  });

  it('swallows refetch failures from push and reconcile', async () => {
    signIn();
    apollo.refetch.mockRejectedValue(new Error('offline'));
    renderHook(() => useNotifications());
    apollo.subscriptionOptions.at(-1)?.onData();
    window.dispatchEvent(new Event('online'));
    await Promise.resolve();
    expect(apollo.refetch).toHaveBeenCalledTimes(2);
  });

  it('reconciles on focus, online and visibility changes while visible', () => {
    signIn();
    const { unmount } = renderHook(() => useNotifications());

    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(apollo.refetch).toHaveBeenCalledTimes(3);

    setHidden(true);
    window.dispatchEvent(new Event('focus'));
    expect(apollo.refetch).toHaveBeenCalledTimes(3);

    setHidden(false);
    unmount();
    window.dispatchEvent(new Event('focus'));
    expect(apollo.refetch).toHaveBeenCalledTimes(3);
  });

  it('skips poll attempts while the document is hidden', () => {
    signIn();
    renderHook(() => useNotifications());
    const skipPoll = apollo.queryOptions.at(-1)?.skipPollAttempt;
    expect(skipPoll?.()).toBe(false);
    setHidden(true);
    expect(skipPoll?.()).toBe(true);
  });
});

describe('notification mutations', () => {
  it('refetch the notification list after marking as read', () => {
    renderHook(() => useMarkAsRead());
    renderHook(() => useMarkAllAsRead());
    expect(apollo.mutationOptions).toEqual([
      { refetchQueries: ['MyNotifications'], awaitRefetchQueries: true },
      { refetchQueries: ['MyNotifications'], awaitRefetchQueries: true },
    ]);
  });
});
