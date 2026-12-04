import { describe, expect, it, vi } from 'vitest';

const { createMapyProvider } = vi.hoisted(() => ({
  createMapyProvider: vi.fn((options: unknown) => ({ options })),
}));
vi.mock('react-mapy/providers/mapy', () => ({ createMapyProvider }));
vi.mock('@/config', () => ({ config: { BASE_API_URL: 'https://api.test/' } }));

import {
  createProxiedMapyProvider,
  MAP_TILE_SESSION_URL,
  MAPY_RASTER_PROXY_URL_TEMPLATE,
} from '@/lib/maps/mapy';

describe('createProxiedMapyProvider', () => {
  it('uses the API proxy template with react-mapy placeholders', () => {
    createProxiedMapyProvider();
    expect(createMapyProvider).toHaveBeenCalledWith({
      proxy: {
        urlTemplate: MAPY_RASTER_PROXY_URL_TEMPLATE.replaceAll(
          '{mapset}',
          '{variant}'
        ),
      },
    });
    expect(MAPY_RASTER_PROXY_URL_TEMPLATE).toContain('{mapset}');
    expect(MAP_TILE_SESSION_URL.endsWith('/rest/v1/maps/tiles/session')).toBe(
      true
    );
  });

  it('keeps caller options and normalises a custom template', () => {
    createProxiedMapyProvider({
      proxy: { urlTemplate: '/tiles/{mapset}/{z}' },
    });
    expect(createMapyProvider).toHaveBeenLastCalledWith({
      proxy: { urlTemplate: '/tiles/{variant}/{z}' },
    });
  });
});
