import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useApi } from '@/hooks/useApi';
import { useAuthStore } from '@/stores/auth';

vi.mock('@/config', () => ({
  config: { BASE_API_URL: 'http://api.test', REQUEST_LOGGING: false },
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  useAuthStore.setState({
    token: 'tok',
    user: { id: 1, email: 'a@b.cz', firstname: 'A', lastname: 'B' },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  useAuthStore.setState({ token: null, user: null });
});

const api = () => renderHook(() => useApi()).result.current;

function lastCall(): { url: string; init: RequestInit } {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error('fetch was not called');
  return { url: String(call[0]), init: call[1] ?? {} };
}

describe('useApi', () => {
  it('GETs with the bearer token and unwraps results', async () => {
    fetchMock.mockResolvedValue(json({ results: { id: 1 } }));
    await expect(api().get('/x')).resolves.toEqual({ id: 1 });
    const { url, init } = lastCall();
    expect(url).toBe('http://api.test/x');
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer tok',
    });
  });

  it('skips auth when requested', async () => {
    fetchMock.mockResolvedValue(json({ results: 1 }));
    await api().get('/x', { skipAuth: true });
    expect(lastCall().init.headers).toEqual({
      'Content-Type': 'application/json',
    });
  });

  it('sends JSON bodies for POST, PUT and PATCH and extra POST headers', async () => {
    fetchMock.mockImplementation(async () => json({ results: 'ok' }));
    const client = api();

    await expect(
      client.post('/p', { a: 1 }, { headers: { 'X-Test': '1' } })
    ).resolves.toBe('ok');
    expect(lastCall().init).toMatchObject({
      method: 'POST',
      body: '{"a":1}',
      headers: expect.objectContaining({ 'X-Test': '1' }),
    });

    await client.put('/p', { b: 2 });
    expect(lastCall().init).toMatchObject({ method: 'PUT', body: '{"b":2}' });

    await client.patch('/p', { c: 3 });
    expect(lastCall().init).toMatchObject({ method: 'PATCH', body: '{"c":3}' });

    await client.delete('/p');
    expect(lastCall().init.method).toBe('DELETE');
  });

  it('returns undefined results for non-JSON success responses', async () => {
    fetchMock.mockResolvedValue(new Response('done', { status: 200 }));
    await expect(api().get('/x')).resolves.toBeUndefined();
  });

  it('signs out on 401', async () => {
    fetchMock.mockResolvedValue(json({}, 401));
    await expect(api().get('/x')).rejects.toThrow('Session expired');
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('joins validation errors', async () => {
    fetchMock.mockResolvedValue(
      json(
        {
          errors: [
            { msg: 'Required', param: 'name' },
            { msg: 'Invalid', param: 'email' },
          ],
        },
        422
      )
    );
    await expect(api().post('/x')).rejects.toThrow(
      'Required: name, Invalid: email'
    );
  });

  it('uses the API message or a status fallback for other errors', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'Nope' }, 400));
    await expect(api().get('/x')).rejects.toThrow('Nope');
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 }));
    await expect(api().get('/x')).rejects.toThrow(
      'Request failed with status 500'
    );
  });

  it('downloads blobs and reports failures', async () => {
    fetchMock.mockResolvedValueOnce(new Response('pdf-bytes'));
    const blob = await api().getBlob('/file');
    expect(blob.size).toBe('pdf-bytes'.length);

    fetchMock.mockResolvedValueOnce(json({ message: 'Missing' }, 404));
    await expect(api().getBlob('/file')).rejects.toThrow('Missing');
  });

  it('logs requests when request logging is enabled', async () => {
    vi.resetModules();
    vi.doMock('@/config', () => ({
      config: { BASE_API_URL: 'http://api.test', REQUEST_LOGGING: true },
    }));
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const mod = await import('@/hooks/useApi');
      fetchMock.mockResolvedValue(json({ results: 1 }));
      const client = renderHook(() => mod.useApi()).result.current;
      await client.get('/x');
      expect(info).toHaveBeenCalledWith('[API] GET http://api.test/x');
    } finally {
      info.mockRestore();
      vi.doUnmock('@/config');
    }
  });
});
