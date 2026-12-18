import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { TFunction } from 'i18next';
import { useEffect, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildClusterIcon,
  buildEventMarkerIcon,
  buildEventTooltipHtml,
  escapeHtml,
  EventMapView,
  getFitBoundsOptions,
  OFEED_MAP_THEMES,
} from '../../../src/pages/Home/EventMapView';
import { renderWithRouter } from '../../utils/router';
import { homeEvent } from './fixtures';

const { fakeMap, markers, themeState, mapProps } = vi.hoisted(() => {
  const markers: {
    latlng: [number, number];
    options: Record<string, unknown>;
    handlers: Record<string, () => void>;
    setIcon: ReturnType<typeof vi.fn>;
    setZIndexOffset: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    tooltip?: string | undefined;
  }[] = [];
  const tilePane = document.createElement('div');
  const fakeMap = {
    fitBounds: vi.fn(),
    getZoom: vi.fn(() => 7),
    setView: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    getPane: vi.fn((): HTMLElement | undefined => tilePane),
    getSize: vi.fn(() => ({ x: 1000, y: 500 })),
    containerPointToLayerPoint: vi.fn(() => ({ x: 0, y: 0 })),
    getBounds: vi.fn(() => ({
      getSouth: () => 49,
      getWest: () => 14,
      getNorth: () => 51,
      getEast: () => 15,
    })),
  };
  return {
    fakeMap,
    tilePane,
    markers,
    themeState: { resolvedTheme: 'light' as 'light' | 'dark' },
    mapProps: { current: {} as Record<string, unknown> },
  };
});

vi.mock('i18next', () => ({
  default: { language: 'cs', resolvedLanguage: 'cs' },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'cs', resolvedLanguage: 'cs' },
  }),
}));
vi.mock('@/components/atoms', () => ({ CountryFlag: () => null }));
vi.mock('next-themes', () => ({ useTheme: () => themeState }));
vi.mock('leaflet', () => {
  const marker = (
    latlng: [number, number],
    options: Record<string, unknown>
  ) => {
    const entry = {
      latlng,
      options,
      handlers: {} as Record<string, () => void>,
      setIcon: vi.fn(),
      setZIndexOffset: vi.fn(),
      remove: vi.fn(),
      tooltip: undefined as string | undefined,
    };
    markers.push(entry);
    const layer = {
      bindTooltip: (html: string) => {
        entry.tooltip = html;
        return layer;
      },
      on: (name: string, handler: () => void) => {
        entry.handlers[name] = handler;
        return layer;
      },
      addTo: () => layer,
      remove: entry.remove,
      setIcon: entry.setIcon,
      setZIndexOffset: entry.setZIndexOffset,
    };
    return layer;
  };
  const divIcon = (options: Record<string, unknown>) => options;
  return { marker, divIcon, default: { marker, divIcon } };
});
vi.mock('react-mapy', () => ({
  LeafletMap: ({
    children,
    whenReady,
    ...props
  }: {
    children: ReactNode;
    whenReady?: (map: unknown) => void;
  }) => {
    mapProps.current = props;
    const [ready, setReady] = useState(false);
    useEffect(() => {
      whenReady?.(fakeMap);
      setReady(true);
    }, [whenReady]);
    return <div data-testid="leaflet-map">{ready ? children : null}</div>;
  },
  MapTileLayer: () => <div data-testid="tile-layer" />,
  loadLeafletMarkerCluster: () => Promise.resolve(),
  useLeafletMap: () => fakeMap,
}));

const t = ((key: string) => key) as TFunction;

const events = [
  homeEvent({ id: 'up-1', name: 'Night Cup', latitude: 50, longitude: 14.5 }),
  homeEvent({
    id: 'live-1',
    name: 'Championship <Sprint>',
    status: 'LIVE',
    latitude: 49.2,
    longitude: 16.6,
  }),
  homeEvent({ id: 'nowhere', name: 'No Coordinates' }),
];

beforeEach(() => {
  markers.length = 0;
  themeState.resolvedTheme = 'light';
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EventMapView', () => {
  it('lists LIVE events first and renders brand markers', async () => {
    await renderWithRouter(<EventMapView events={events} t={t} />);
    const list = screen.getByRole('list', { name: 'Pages.Home.Map.ListLabel' });
    const links = within(list).getAllByRole('link');
    expect(links[0]).toHaveTextContent('Championship <Sprint>');
    expect(links).toHaveLength(3);

    await waitFor(() => expect(markers.length).toBeGreaterThanOrEqual(2));
    const liveMarker = markers.find(m => m.latlng[0] === 49.2);
    expect(
      String((liveMarker?.options.icon as { html: string }).html)
    ).toContain('event-map-marker--live');
    expect(liveMarker?.tooltip).toContain('Championship &lt;Sprint&gt;');
    expect(mapProps.current.theme).toEqual(OFEED_MAP_THEMES.light);
    expect(screen.getByTestId('tile-layer')).toBeInTheDocument();
    expect(fakeMap.fitBounds).toHaveBeenCalled();
  });

  it('highlights the marker of the hovered list row', async () => {
    await renderWithRouter(<EventMapView events={events} t={t} />);
    await waitFor(() => expect(markers.length).toBeGreaterThanOrEqual(2));
    const row = screen.getAllByRole('link', { name: /Night Cup/ })[0]!;
    fireEvent.mouseEnter(row);
    const upMarker = markers.filter(m => m.latlng[0] === 50).at(-1);
    await waitFor(() => expect(upMarker?.setIcon).toHaveBeenCalled());
    expect(
      String(
        (upMarker?.setIcon.mock.calls.at(-1)?.[0] as { html: string }).html
      )
    ).toContain('event-map-marker--selected');
    fireEvent.mouseLeave(row);
    fireEvent.focus(row);
    fireEvent.blur(row);
  });

  it('navigates to the event when a marker is clicked', async () => {
    await renderWithRouter(<EventMapView events={events} t={t} />);
    await waitFor(() => expect(markers.length).toBeGreaterThanOrEqual(2));
    await act(async () => {
      markers.find(m => m.latlng[0] === 50)?.handlers.click?.();
    });
    await waitFor(() =>
      expect(
        document.querySelector('[data-route="/events/$eventId"]')
      ).not.toBeNull()
    );
  });

  it('filters the list to the visible area and resets it', async () => {
    await renderWithRouter(<EventMapView events={events} t={t} />);
    const search = await screen.findByRole('button', {
      name: /Pages.Home.Map.SearchArea/,
    });
    await waitFor(() => expect(search).toBeEnabled());
    fireEvent.click(search);
    const list = screen.getByRole('list', { name: 'Pages.Home.Map.ListLabel' });
    expect(within(list).getAllByRole('link')).toHaveLength(1);
    expect(within(list).getByRole('link')).toHaveTextContent('Night Cup');

    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Home.Map.ShowAll/ })
    );
    expect(within(list).getAllByRole('link')).toHaveLength(3);
  });

  it('zooms and locates the user', async () => {
    const getCurrentPosition = vi.fn(
      (
        success: (position: {
          coords: { latitude: number; longitude: number };
        }) => void
      ) => success({ coords: { latitude: 50.1, longitude: 14.4 } })
    );
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: { getCurrentPosition },
    });
    await renderWithRouter(<EventMapView events={events} t={t} />);
    const zoomIn = screen.getByRole('button', {
      name: 'Pages.Home.Infinite.MapZoomIn',
    });
    await waitFor(() => expect(zoomIn).toBeEnabled());
    fireEvent.click(zoomIn);
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Home.Infinite.MapZoomOut' })
    );
    expect(fakeMap.zoomIn).toHaveBeenCalled();
    expect(fakeMap.zoomOut).toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Home.Map.Locate' })
    );
    await waitFor(() =>
      expect(fakeMap.setView).toHaveBeenCalledWith([50.1, 14.4], 11)
    );
  });

  it('reports a location error', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: {
        getCurrentPosition: (_ok: unknown, fail: () => void) => fail(),
      },
    });
    await renderWithRouter(<EventMapView events={events} t={t} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Home.Map.Locate' })
    );
    expect(
      await screen.findByText('Pages.Home.Map.LocateError')
    ).toBeInTheDocument();
  });

  it('uses the dark theme, a single-event centre and the no-coordinates hint', async () => {
    themeState.resolvedTheme = 'dark';
    const { unmount } = await renderWithRouter(
      <EventMapView events={[events[0]!]} t={t} />
    );
    expect(mapProps.current.theme).toEqual(OFEED_MAP_THEMES.dark);
    expect(mapProps.current.zoom).toBe(13);
    unmount();

    await renderWithRouter(<EventMapView events={[events[2]!]} t={t} />);
    expect(
      screen.getByText('Pages.Home.Infinite.MapNoCoordinates')
    ).toBeInTheDocument();
  });
});

describe('EventMapView helpers', () => {
  const mappable = {
    id: 'a',
    name: 'A & B',
    date: '7. 12. 2026',
    shortDate: '7. 12.',
    live: false,
    status: 'DONE' as const,
    statusLabel: 'Done',
    zeroTime: '10:00:00',
    featuredImage: 'https://example.test/a.jpg',
    latitude: 50,
    longitude: 14,
    location: 'Praha',
  };

  it('escapes tooltip content and includes the status and action', () => {
    const html = buildEventTooltipHtml(mappable, 'Detail');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('event-map-tooltip-card__status--done');
    expect(html).toContain('10:00');
    expect(html).toContain('Detail →');
    expect(escapeHtml('"<>&')).toBe('&quot;&lt;&gt;&amp;');
  });

  it('builds selected, live and cluster icons', () => {
    const selected = buildEventMarkerIcon(
      mappable,
      true,
      'Live'
    ) as unknown as {
      html: string;
      iconSize: number[];
    };
    expect(selected.html).toContain('A &amp; B');
    expect(selected.iconSize).toEqual([30, 30]);
    const live = buildEventMarkerIcon(
      { ...mappable, live: true },
      false,
      'Live'
    ) as unknown as { html: string };
    expect(live.html).toContain('Live · 7. 12.');
    expect((buildClusterIcon(4) as unknown as { html: string }).html).toContain(
      '>4<'
    );
  });

  it('pads fitBounds for the floating list on desktop', () => {
    expect(getFitBoundsOptions(true).paddingTopLeft).toEqual([520, 96]);
    expect(getFitBoundsOptions(false).paddingTopLeft).toEqual([32, 48]);
  });
});
