import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  logout: vi.fn(),
  auth: { token: 'tok' as string | null },
  fetch: vi.fn(),
}));

// Replace response schemas by pass-through parsers so the tests exercise the
// hook wiring (endpoint, payload, error handling) and not the contracts.
vi.mock('@repo/shared', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  const passthrough = { parse: (value: unknown) => value };
  const patched: Record<string, unknown> = { ...actual };
  for (const key of Object.keys(actual)) {
    if (/^admin.*Schema$/.test(key)) patched[key] = passthrough;
  }
  return patched;
});
vi.mock('@/config', () => ({ config: { BASE_API_URL: 'http://api.test' } }));
vi.mock('@/hooks/useApi', () => ({ useApi: () => mocks.api }));
vi.mock('@/hooks/useAuth', () => ({
  useAuthForRequest: () => ({ token: mocks.auth.token, logout: mocks.logout }),
}));

import * as hooks from '@/pages/Admin/admin.hooks';

function wrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.token = 'tok';
  vi.stubGlobal('fetch', mocks.fetch);
  for (const fn of Object.values(mocks.api)) fn.mockResolvedValue({ ok: true });
});

type QueryLike = { isSuccess: boolean; fetchStatus: string; data: unknown };

describe('admin queries', () => {
  it.each<[string, () => QueryLike]>([
    ['dashboard', () => hooks.useAdminDashboardQuery()],
    ['users', () => hooks.useAdminUsersQuery({ q: 'a' })],
    ['events', () => hooks.useAdminEventsQuery({ q: 'a' })],
    ['system messages', () => hooks.useAdminSystemMessagesQuery()],
    ['ranking overview', () => hooks.useAdminCzechRankingOverviewQuery()],
    ['registration sync', () => hooks.useAdminRegistrationSyncStatusQuery()],
    ['registrations', () => hooks.useAdminRegistrationsQuery({ q: 'novak' })],
    ['clubs', () => hooks.useAdminRegistrationClubsQuery()],
    [
      'snapshot detail',
      () =>
        hooks.useAdminCzechRankingSnapshotDetailQuery({
          rankingType: 'FOREST',
          rankingCategory: 'M21',
          validForMonth: '2026-11',
        } as never),
    ],
    [
      'event detail',
      () =>
        hooks.useAdminCzechRankingEventDetailQuery({
          externalEventId: '9',
          rankingType: 'FOREST',
          rankingCategory: 'M21',
        } as never),
    ],
  ])('loads %s through the api client', async (_name, useHook) => {
    const { result } = renderHook(useHook, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mocks.api.get).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual({ ok: true });
  });

  it('does not fetch details without params', () => {
    const snapshot = renderHook(
      () => hooks.useAdminCzechRankingSnapshotDetailQuery(null),
      { wrapper: wrapper() }
    );
    const event = renderHook(
      () => hooks.useAdminCzechRankingEventDetailQuery(null),
      { wrapper: wrapper() }
    );
    expect(snapshot.result.current.fetchStatus).toBe('idle');
    expect(event.result.current.fetchStatus).toBe('idle');
    expect(mocks.api.get).not.toHaveBeenCalled();
  });

  it('skips the events query when disabled', () => {
    const { result } = renderHook(
      () => hooks.useAdminEventsQuery({ enabled: false }),
      { wrapper: wrapper() }
    );
    expect(result.current.fetchStatus).toBe('idle');
  });
});

describe('admin mutations', () => {
  it('maps each mutation to the matching HTTP verb', async () => {
    const w = wrapper();
    const active = renderHook(() => hooks.useAdminUserActiveMutation(), {
      wrapper: w,
    });
    await active.result.current.mutateAsync({ userId: 1, active: false });
    expect(mocks.api.patch).toHaveBeenCalledWith(expect.any(String), {
      active: false,
    });

    const del = renderHook(() => hooks.useAdminUserDeleteMutation(), {
      wrapper: w,
    });
    await del.result.current.mutateAsync(2);
    expect(mocks.api.delete).toHaveBeenCalledTimes(1);

    const verify = renderHook(
      () => hooks.useAdminUserRequestVerificationMutation(),
      { wrapper: w }
    );
    await verify.result.current.mutateAsync(3);
    const [, , options] = mocks.api.post.mock.calls[0] as [
      string,
      undefined,
      { headers: Record<string, string> },
    ];
    expect(options.headers['x-orienteerfeed-app-activate-user-url']).toContain(
      window.location.origin
    );

    const create = renderHook(
      () => hooks.useAdminSystemMessageCreateMutation(),
      { wrapper: w }
    );
    await create.result.current.mutateAsync({ title: 'x' } as never);
    expect(mocks.api.post).toHaveBeenLastCalledWith(expect.any(String), {
      title: 'x',
    });

    const update = renderHook(
      () => hooks.useAdminSystemMessageUpdateMutation(),
      { wrapper: w }
    );
    await update.result.current.mutateAsync({
      messageId: 4,
      data: { title: 'y' } as never,
    });
    expect(mocks.api.patch).toHaveBeenLastCalledWith(expect.any(String), {
      title: 'y',
    });

    const remove = renderHook(
      () => hooks.useAdminSystemMessageDeleteMutation(),
      { wrapper: w }
    );
    await remove.result.current.mutateAsync(5);
    expect(mocks.api.delete).toHaveBeenCalledTimes(2);

    const sync = renderHook(
      () => hooks.useAdminCzechRankingOrisSyncMutation(),
      { wrapper: w }
    );
    await sync.result.current.mutateAsync('ALL');
    expect(mocks.api.post).toHaveBeenLastCalledWith(expect.any(String), {
      scope: 'ALL',
    });

    const regSync = renderHook(
      () => hooks.useAdminRegistrationOrisSyncMutation(),
      { wrapper: w }
    );
    await regSync.result.current.mutateAsync({ mode: 'FULL' } as never);
    expect(mocks.api.post).toHaveBeenLastCalledWith(expect.any(String), {
      mode: 'FULL',
    });

    const clearSnapshots = renderHook(
      () => hooks.useAdminCzechRankingClearSnapshotsMutation(),
      { wrapper: w }
    );
    await clearSnapshots.result.current.mutateAsync(undefined);
    await clearSnapshots.result.current.mutateAsync({
      validForMonth: '2026-11',
    });

    const clearEvents = renderHook(
      () => hooks.useAdminCzechRankingClearEventResultsMutation(),
      { wrapper: w }
    );
    await clearEvents.result.current.mutateAsync(undefined);
    await clearEvents.result.current.mutateAsync({ externalEventId: '9' });
    expect(mocks.api.delete).toHaveBeenCalledTimes(6);
  });
});

describe('useAdminCzechRankingSnapshotUploadMutation', () => {
  const input = {
    rankingType: 'FOREST',
    rankingCategory: 'M21',
    validForMonth: '2026-11',
    file: new Blob(['a;b']),
    fileName: 'rank.csv',
  } as never;

  it('posts multipart data with the bearer token', async () => {
    mocks.fetch.mockResolvedValue(jsonResponse({ results: { imported: 2 } }));
    const { result } = renderHook(
      () => hooks.useAdminCzechRankingSnapshotUploadMutation(),
      { wrapper: wrapper() }
    );

    await expect(result.current.mutateAsync(input)).resolves.toEqual({
      imported: 2,
    });
    const [url, init] = mocks.fetch.mock.calls[0] as [string, RequestInit];
    expect(url.startsWith('http://api.test')).toBe(true);
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
  });

  it('omits the Authorization header without a token', async () => {
    mocks.auth.token = null;
    mocks.fetch.mockResolvedValue(jsonResponse({ results: {} }));
    const { result } = renderHook(
      () => hooks.useAdminCzechRankingSnapshotUploadMutation(),
      { wrapper: wrapper() }
    );
    await result.current.mutateAsync(input);
    const [, init] = mocks.fetch.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toBeUndefined();
  });

  it('logs out on 401', async () => {
    mocks.fetch.mockResolvedValue(jsonResponse({}, { status: 401 }));
    const { result } = renderHook(
      () => hooks.useAdminCzechRankingSnapshotUploadMutation(),
      { wrapper: wrapper() }
    );
    await expect(result.current.mutateAsync(input)).rejects.toThrow(
      'Session expired'
    );
    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it('joins validation errors', async () => {
    mocks.fetch.mockResolvedValue(
      jsonResponse(
        {
          errors: [
            { msg: 'bad', param: 'file' },
            { msg: 'req', param: 'x' },
          ],
        },
        { status: 422 }
      )
    );
    const { result } = renderHook(
      () => hooks.useAdminCzechRankingSnapshotUploadMutation(),
      { wrapper: wrapper() }
    );
    await expect(result.current.mutateAsync(input)).rejects.toThrow(
      'bad: file, req: x'
    );
  });

  it('uses the API message, then the status as fallback', async () => {
    mocks.fetch.mockResolvedValueOnce(
      jsonResponse({ message: 'Nope' }, { status: 400 })
    );
    const { result } = renderHook(
      () => hooks.useAdminCzechRankingSnapshotUploadMutation(),
      { wrapper: wrapper() }
    );
    await expect(result.current.mutateAsync(input)).rejects.toThrow('Nope');

    mocks.fetch.mockResolvedValueOnce(
      new Response('oops', {
        status: 500,
        headers: { 'content-type': 'text/plain' },
      })
    );
    await expect(result.current.mutateAsync(input)).rejects.toThrow(
      'Request failed with status 500'
    );
  });
});
