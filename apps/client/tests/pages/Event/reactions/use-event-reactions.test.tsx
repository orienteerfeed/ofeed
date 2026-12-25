import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEventReactions } from '@/pages/Event/reactions/useEventReactions';

const mocks = vi.hoisted(() => ({
  client: { query: vi.fn(), mutate: vi.fn() },
  subscription: { onData: undefined as undefined | ((arg: unknown) => void) },
}));

vi.mock('@apollo/client/react', () => ({
  useApolloClient: () => mocks.client,
  useSubscription: (
    _query: unknown,
    options: { onData: (arg: unknown) => void }
  ) => {
    mocks.subscription.onData = options.onData;
    return {};
  },
}));

const snapshot = (
  mine: Array<{ competitorId: number; reaction: string }> = []
) => ({
  data: {
    eventReactions: {
      settings: {
        enabled: true,
        negativePolicy: 'ALLOW',
        requireSignIn: false,
      },
      windowOpen: true,
      positiveOnlyClassIds: [],
      competitors: [
        { competitorId: 1, counts: [{ reaction: 'like', count: 2 }] },
        { competitorId: 2, counts: [{ reaction: 'fire', count: 1 }] },
      ],
      mine,
    },
  },
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

async function setup() {
  mocks.client.query.mockResolvedValue(snapshot());
  const hook = renderHook(() => useEventReactions('evt', vi.fn()));
  await waitFor(() =>
    expect(hook.result.current.state.settings).not.toBeNull()
  );
  return hook;
}

describe('useEventReactions rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exposes whether the reaction window is open', async () => {
    const { result } = await setup();
    expect(result.current.state.windowOpen).toBe(true);
  });

  it('rolls back only the failed competitor and keeps reactions on other rows', async () => {
    const { result } = await setup();
    const slow = deferred<never>();
    mocks.client.mutate
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({
        data: {
          setCompetitorReaction: {
            reaction: 'fire',
            counts: [{ reaction: 'fire', count: 2 }],
          },
        },
      });

    let failed!: Promise<void>;
    await act(async () => {
      failed = result.current.react(1, 'heart').catch(() => undefined);
    });
    await act(async () => {
      await result.current.react(2, 'fire');
    });
    expect(result.current.state.mine.get(2)).toBe('fire');

    await act(async () => {
      slow.reject(new Error('network'));
      await failed;
    });

    expect(result.current.state.mine.has(1)).toBe(false);
    expect(result.current.state.mine.get(2)).toBe('fire');
    expect(result.current.state.counts.get(1)).toEqual([
      { reaction: 'like', count: 2 },
    ]);
    expect(result.current.state.counts.get(2)).toEqual([
      { reaction: 'fire', count: 2 },
    ]);
  });

  it('keeps counts pushed by the server while the request was in flight', async () => {
    const { result } = await setup();
    const slow = deferred<never>();
    mocks.client.mutate.mockReturnValueOnce(slow.promise);

    let failed!: Promise<void>;
    await act(async () => {
      failed = result.current.react(1, 'heart').catch(() => undefined);
    });
    act(() => {
      mocks.subscription.onData?.({
        data: {
          data: {
            reactionsUpdated: {
              full: false,
              competitors: [
                { competitorId: 1, counts: [{ reaction: 'like', count: 5 }] },
              ],
              bursts: [],
            },
          },
        },
      });
    });
    await act(async () => {
      slow.reject(new Error('network'));
      await failed;
    });

    expect(result.current.state.counts.get(1)).toEqual([
      { reaction: 'like', count: 5 },
    ]);
  });

  it('reverts the optimistic count when nothing arrived meanwhile', async () => {
    const { result } = await setup();
    mocks.client.mutate.mockRejectedValueOnce(new Error('boom'));
    await act(async () => {
      await result.current.react(1, 'heart').catch(() => undefined);
    });
    expect(result.current.state.counts.get(1)).toEqual([
      { reaction: 'like', count: 2 },
    ]);
    expect(result.current.state.mine.has(1)).toBe(false);
  });
});
