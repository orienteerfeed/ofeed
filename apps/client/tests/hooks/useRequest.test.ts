import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { authenticatedFetch, toast } = vi.hoisted(() => ({
  authenticatedFetch: vi.fn<typeof fetch>(),
  toast: vi.fn(),
}));

vi.mock('@/config', () => ({
  config: { BASE_API_URL: 'http://api.test', REQUEST_LOGGING: false },
}));
vi.mock('@/stores/auth/session-manager', () => ({ authenticatedFetch }));
vi.mock('@/utils', () => ({ toast }));

import { useRequest } from '@/hooks/useRequest';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function initOf(mock: ReturnType<typeof vi.fn<typeof fetch>>): RequestInit {
  const call = mock.mock.calls.at(-1);
  if (!call) throw new Error('fetch was not called');
  return call[1] ?? {};
}

describe('useRequest', () => {
  it('starts idle and honours initial state', () => {
    const { result } = renderHook(() => useRequest<number>({ data: 5 }));
    expect(result.current).toMatchObject({
      data: 5,
      isLoading: false,
      error: null,
    });
  });

  it('uses the authenticated fetch, stores results and calls onSuccess', async () => {
    authenticatedFetch.mockResolvedValue(json({ results: { id: 1 } }));
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useRequest<{ id: number }>());

    await act(() => result.current.request('/items', { onSuccess }));

    expect(authenticatedFetch).toHaveBeenCalledWith(
      'http://api.test/items',
      expect.objectContaining({
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      })
    );
    expect(result.current.data).toEqual({ id: 1 });
    expect(result.current.isLoading).toBe(false);
    expect(onSuccess).toHaveBeenCalledWith({ id: 1 });
  });

  it('keeps payloads without a results wrapper and supports skipAuth', async () => {
    fetchMock.mockResolvedValue(json({ plain: true }));
    const { result } = renderHook(() => useRequest());

    await act(() =>
      result.current.request('/public', { skipAuth: true, method: 'POST' })
    );

    expect(fetchMock).toHaveBeenCalled();
    expect(authenticatedFetch).not.toHaveBeenCalled();
    expect(result.current.data).toEqual({ plain: true });
  });

  it('normalises Headers instances and tuple arrays', async () => {
    authenticatedFetch.mockImplementation(async () => json({ results: 1 }));
    const { result } = renderHook(() => useRequest());

    await act(() =>
      result.current.request('/a', {
        headers: new Headers({ 'X-One': '1' }),
      })
    );
    expect(initOf(authenticatedFetch).headers).toEqual({
      'x-one': '1',
      'Content-Type': 'application/json',
    });

    await act(() =>
      result.current.request('/b', {
        headers: [['Content-Type', 'text/plain']],
      })
    );
    expect(initOf(authenticatedFetch).headers).toEqual({
      'Content-Type': 'text/plain',
    });
  });

  it('does not force a JSON content type for FormData bodies', async () => {
    authenticatedFetch.mockResolvedValue(json({ results: 1 }));
    const { result } = renderHook(() => useRequest());
    await act(() =>
      result.current.request('/upload', {
        method: 'POST',
        body: new FormData(),
      })
    );
    expect(initOf(authenticatedFetch).headers).toEqual({});
  });

  it('treats empty non-JSON success responses as empty objects', async () => {
    authenticatedFetch.mockResolvedValue(new Response(null, { status: 204 }));
    const { result } = renderHook(() => useRequest());
    await act(() => result.current.request('/x'));
    expect(result.current.data).toEqual({});
  });

  it('reports validation errors with a toast and onError', async () => {
    authenticatedFetch.mockResolvedValue(
      json({ errors: [{ msg: 'Required', param: 'name' }] }, 422)
    );
    const onError = vi.fn();
    const { result } = renderHook(() => useRequest());

    await act(() => result.current.request('/x', { onError }));

    expect(result.current.error).toBe('Required: name');
    expect(onError).toHaveBeenCalledWith('Required: name');
    expect(toast).toHaveBeenCalledWith({
      title: 'Request Failed',
      description: 'Required: name',
      variant: 'error',
    });
  });

  it('uses the API message or a status fallback', async () => {
    const { result } = renderHook(() => useRequest());
    authenticatedFetch.mockResolvedValueOnce(json({ message: 'Nope' }, 400));
    await act(() => result.current.request('/x'));
    expect(result.current.error).toBe('Nope');

    authenticatedFetch.mockResolvedValueOnce(new Response('', { status: 500 }));
    await act(() => result.current.request('/x'));
    expect(result.current.error).toBe('Request failed with status 500');
  });

  it('does not toast on expired sessions', async () => {
    authenticatedFetch.mockResolvedValue(json({}, 401));
    const { result } = renderHook(() => useRequest());
    await act(() => result.current.request('/x'));
    expect(result.current.error).toBe('Session expired. Please sign in again.');
    expect(toast).not.toHaveBeenCalled();
  });

  it('uses a generic message for non-Error rejections', async () => {
    authenticatedFetch.mockRejectedValue('boom');
    const { result } = renderHook(() => useRequest());
    await act(() => result.current.request('/x'));
    expect(result.current.error).toBe('An unexpected error occurred');
  });

  it('ignores aborted requests', async () => {
    authenticatedFetch.mockRejectedValueOnce(
      new DOMException('aborted', 'AbortError')
    );
    authenticatedFetch.mockRejectedValueOnce({ name: 'AbortError' });
    const onError = vi.fn();
    const { result } = renderHook(() => useRequest());
    await act(() => result.current.request('/x', { onError }));
    await act(() => result.current.request('/x', { onError }));
    expect(onError).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it('aborts the previous in-flight request when a new one starts', async () => {
    let firstSignal: AbortSignal | null | undefined;
    authenticatedFetch.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          firstSignal = init?.signal;
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
        })
    );
    authenticatedFetch.mockResolvedValueOnce(json({ results: 'second' }));
    const { result } = renderHook(() => useRequest<string>());

    let first: Promise<void> | undefined;
    act(() => {
      first = result.current.request('/slow');
    });
    await act(() => result.current.request('/fast'));
    await act(async () => {
      await first;
    });

    expect(firstSignal?.aborted).toBe(true);
    expect(result.current.data).toBe('second');
  });

  it('clears error and data', async () => {
    authenticatedFetch.mockResolvedValue(json({ message: 'x' }, 400));
    const { result } = renderHook(() => useRequest<number>({ data: 1 }));
    await act(() => result.current.request('/x'));
    expect(result.current.error).toBe('x');
    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
    act(() => result.current.clearData());
    expect(result.current.data).toBeNull();
  });

  it('logs when request logging is enabled', async () => {
    vi.resetModules();
    vi.doMock('@/config', () => ({
      config: { BASE_API_URL: 'http://api.test', REQUEST_LOGGING: true },
    }));
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const mod = await import('@/hooks/useRequest');
      authenticatedFetch.mockResolvedValue(json({ results: 1 }));
      const { result } = renderHook(() => mod.useRequest());
      await act(() => result.current.request('/x'));
      expect(info).toHaveBeenCalledWith('[API] GET /x', {});
    } finally {
      info.mockRestore();
      vi.doUnmock('@/config');
    }
  });
});
