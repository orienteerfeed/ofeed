import { describe, expect, it, vi } from 'vitest';

const configState = vi.hoisted(() => ({
  DOCS_URL: 'https://docs.test',
  DEFAULT_LANGUAGE: 'en',
  BOARD_APP_URL: 'https://board.test',
}));
vi.mock('@/config', () => ({ default: configState, config: configState }));

import {
  buildBoardEventUrl,
  buildExternalEventUrl,
  buildLocalizedDocsUrl,
  externalLinks,
} from '@/lib/paths/externalLinks';

describe('buildExternalEventUrl', () => {
  it('returns null for blank ids', () => {
    expect(buildExternalEventUrl('ORIS', null)).toBeNull();
    expect(buildExternalEventUrl('ORIS', undefined)).toBeNull();
    expect(buildExternalEventUrl('ORIS', '   ')).toBeNull();
  });

  it('defaults to ORIS and encodes the id', () => {
    expect(buildExternalEventUrl(undefined, ' 123 ')).toBe(
      'https://oris.ceskyorientak.cz/Zavod?id=123'
    );
    expect(buildExternalEventUrl('EVENTOR', 'a/b')).toBe(
      'https://eventor.orienteering.sport/Events/Show/a%2Fb'
    );
  });
});

describe('buildLocalizedDocsUrl with configured defaults', () => {
  it('uses the configured docs URL and default language', () => {
    expect(buildLocalizedDocsUrl(undefined)).toBe('https://docs.test/');
    expect(buildLocalizedDocsUrl('cs')).toBe('https://docs.test/cs/');
  });

  it('returns an unparsable base URL unchanged', () => {
    expect(buildLocalizedDocsUrl('cs', { baseUrl: 'not a url' })).toBe(
      'not a url'
    );
  });

  it('does not duplicate an existing language prefix', () => {
    expect(
      buildLocalizedDocsUrl('cs', { baseUrl: 'https://docs.test/cs/intro' })
    ).toBe('https://docs.test/cs/intro/');
  });

  it('honours custom localized languages and an empty default language', () => {
    expect(
      buildLocalizedDocsUrl('de_AT', {
        defaultLanguage: '',
        localizedLanguages: ['DE', ''],
      })
    ).toBe('https://docs.test/de/');
  });
});

describe('buildBoardEventUrl', () => {
  it('returns null for blank ids', () => {
    expect(buildBoardEventUrl(null)).toBeNull();
    expect(buildBoardEventUrl(' ')).toBeNull();
  });

  it('builds an encoded board URL', () => {
    expect(buildBoardEventUrl('a b')).toBe(
      'https://board.test/events/ofeed/a%20b'
    );
  });

  it('returns null when the board base URL is invalid', () => {
    configState.BOARD_APP_URL = 'not a url';
    try {
      expect(buildBoardEventUrl('e1')).toBeNull();
    } finally {
      configState.BOARD_APP_URL = 'https://board.test';
    }
  });
});

describe('externalLinks', () => {
  it('exposes app and community links', () => {
    expect(externalLinks.docs).toBe('https://docs.test');
    expect(externalLinks.board).toBe('https://board.test');
    expect(externalLinks.github).toMatch(/^https:\/\/github\.com\//);
  });
});
