import type { i18n as I18n } from 'i18next';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let i18n: I18n;
const cookieWrites: string[] = [];
const cookieDescriptor = Object.getOwnPropertyDescriptor(
  Document.prototype,
  'cookie'
);

function stubHostname(hostname: string) {
  vi.spyOn(window, 'location', 'get').mockReturnValue({
    ...window.location,
    hostname,
  });
}

beforeAll(async () => {
  Object.defineProperty(document, 'cookie', {
    configurable: true,
    get: () => '',
    set: (value: string) => {
      cookieWrites.push(value);
    },
  });
  // Detection order is querystring -> localStorage -> navigator.
  localStorage.setItem('i18nextLng', 'de');
  i18n = (await import('@/i18n/i18n')).default;
  await vi.waitFor(() => expect(i18n.isInitialized).toBe(true));
});

afterAll(() => {
  if (cookieDescriptor) {
    Object.defineProperty(document, 'cookie', cookieDescriptor);
  }
  vi.restoreAllMocks();
});

describe('i18n bootstrap', () => {
  it('detects the stored language before the browser language', () => {
    expect(i18n.language).toBe('de');
    expect(i18n.resolvedLanguage).toBe('de');
    expect(i18n.options.supportedLngs).toEqual(
      expect.arrayContaining(['en', 'cs', 'es', 'de', 'fr', 'ro', 'sv'])
    );
    expect(i18n.options.defaultNS).toBe('translation');
  });

  it('loads namespace resources lazily per language', async () => {
    await i18n.changeLanguage('en');
    await i18n.loadNamespaces(['translation', 'common']);
    expect(i18n.hasResourceBundle('en', 'translation')).toBe(true);
    expect(i18n.hasResourceBundle('en', 'common')).toBe(true);
  });

  it('falls back to Czech for unsupported languages', async () => {
    await i18n.changeLanguage('pl');
    expect(i18n.resolvedLanguage).toBe('cs');
  });

  it('falls back through explicit regional mappings', () => {
    expect(
      i18n.services.languageUtils.getFallbackCodes(
        i18n.options.fallbackLng,
        'sv-SE'
      )
    ).toEqual(['sv']);
  });

  it('writes a host-only cookie on localhost when the language changes', async () => {
    stubHostname('localhost');
    cookieWrites.length = 0;
    await i18n.changeLanguage('fr');
    expect(cookieWrites.at(-1)).toBe(
      'i18nextLng=fr; path=/; max-age=31536000; SameSite=lax'
    );
  });

  it('shares the cookie across subdomains of the registrable domain', async () => {
    stubHostname('app.orienteerfeed.com');
    cookieWrites.length = 0;
    await i18n.changeLanguage('sv');
    expect(cookieWrites.at(-1)).toBe(
      'i18nextLng=sv; path=/; domain=.orienteerfeed.com; max-age=31536000; SameSite=lax'
    );
  });
});
