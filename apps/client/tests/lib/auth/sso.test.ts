import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { authenticatedFetch, getDeviceMetadata } = vi.hoisted(() => ({
  authenticatedFetch: vi.fn<typeof fetch>(),
  getDeviceMetadata: vi.fn(() => ({
    deviceId: '00000000-0000-4000-8000-000000000000',
    deviceName: 'Test browser',
  })),
}));

vi.mock('@/config', () => ({
  config: { BASE_API_URL: 'http://api.test' },
}));
vi.mock('@/stores/auth/session-manager', () => ({
  authenticatedFetch,
  getDeviceMetadata,
}));

import { SSO_PROVIDER_LABELS, startSso } from '@/lib/auth/sso';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let assign: ReturnType<typeof vi.fn<(url: string) => void>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  assign = vi.fn<(url: string) => void>();
  vi.spyOn(window, 'location', 'get').mockReturnValue({
    ...window.location,
    assign,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('startSso', () => {
  it('exposes human readable provider labels', () => {
    expect(SSO_PROVIDER_LABELS).toEqual({
      oris: 'ORIS',
      google: 'Google',
      github: 'GitHub',
    });
  });

  it('starts a login with a plain credentialed fetch and navigates to the provider', async () => {
    fetchMock.mockResolvedValue(
      json({ results: { data: { authorizeUrl: 'https://idp.test/auth' } } })
    );

    await startSso('google', 'login');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'http://api.test/rest/v1/auth/sso/google/start?deviceId=00000000-0000-4000-8000-000000000000&deviceName=Test+browser&mode=login'
    );
    expect(init?.credentials).toBe('include');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(authenticatedFetch).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('https://idp.test/auth');
  });

  it('uses the authenticated fetch when linking an identity', async () => {
    authenticatedFetch.mockResolvedValue(
      json({ results: { data: { authorizeUrl: 'https://idp.test/link' } } })
    );

    await startSso('oris', 'link');

    expect(authenticatedFetch).toHaveBeenCalledWith(
      expect.stringContaining('/auth/sso/oris/start?'),
      expect.objectContaining({ credentials: 'include' })
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('https://idp.test/link');
  });

  it('throws when the API rejects the request', async () => {
    fetchMock.mockResolvedValue(json({}, 503));
    await expect(startSso('github', 'login')).rejects.toThrow(
      'SSO start failed with status 503'
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing URL', {}],
    ['a non-HTTPS URL', { results: { data: { authorizeUrl: 'http://x' } } }],
    ['a non-string URL', { results: { data: { authorizeUrl: 42 } } }],
  ])('rejects %s', async (_label, body) => {
    fetchMock.mockResolvedValue(json(body));
    await expect(startSso('google', 'login')).rejects.toThrow(
      'Invalid SSO authorize URL'
    );
    expect(assign).not.toHaveBeenCalled();
  });
});
