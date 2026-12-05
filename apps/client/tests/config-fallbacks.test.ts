import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  delete window.__OFEED_RUNTIME_CONFIG__;
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('frontend configuration fallbacks', () => {
  it('uses the browser origin when no API URL is configured', async () => {
    vi.stubEnv('VITE_BASE_API_URL', undefined);
    vi.stubEnv('VITE_PUBLIC_URL', undefined);

    const { config } = await import('../src/config');

    expect(config.BASE_API_URL).toBe(window.location.origin);
    expect(config.PUBLIC_URL).toBe(window.location.origin);
  });

  it('fails fast when the API URL is configured but empty', async () => {
    vi.stubEnv('VITE_BASE_API_URL', '');

    await expect(import('../src/config')).rejects.toThrow(
      '[config] Missing required env: VITE_BASE_API_URL'
    );
  });

  it('enables debug logging flags together', async () => {
    window.__OFEED_RUNTIME_CONFIG__ = { VITE_DEBUG_LOGGING: 'true' };

    const { config } = await import('../src/config');

    expect(config.DEBUG_LOGGING).toBe(true);
    expect(config.REQUEST_LOGGING).toBe(true);
    expect(config.I18N_LOGGING).toBe(true);
  });
});
