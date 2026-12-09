import { formatTimeToHms } from '@/lib/date';
import { resolveFeaturedImageUrl } from '@/lib/images';
import {
  createProxiedMapyProvider,
  MAP_TILE_SESSION_URL,
  USE_SAME_ORIGIN_MAP_TILE_ACCESS,
} from '@/lib/maps/mapy';
import { PATHNAMES } from '@/lib/paths/pathnames';
import { cn } from '@/lib/utils';
import {
  resolveSupportedMapTileLang,
  type SupportedMapTileMapset,
} from '@repo/shared';
import { useNavigate } from '@tanstack/react-router';
import i18n, { type TFunction } from 'i18next';
import * as Leaflet from 'leaflet';
import { divIcon, marker } from 'leaflet';
import { LocateFixed, Loader2, Minus, Plus, Search, X } from 'lucide-react';
import { useTheme } from 'next-themes';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  LeafletMap,
  loadLeafletMarkerCluster,
  MapTileLayer,
  useLeafletMap,
  type MapTheme,
} from 'react-mapy';
import { EventRow } from './EventListParts';
import { EventsEmptyIllustration } from './EventsEmptyIllustration';
import './EventMapView.css';
import {
  filterEventsInBounds,
  getEventDateParts,
  splitLiveEvents,
  type GeoBoundsLike,
} from './eventListUtils';
import type { HomeEventListItem } from './types';

interface EventMapViewProps {
  events: HomeEventListItem[];
  t: TFunction;
}

interface MapPoint {
  lat: number;
  lng: number;
}

interface MappableEvent {
  id: string;
  name: string;
  date: string;
  /** Short marker label, e.g. `7. 12.`. */
  shortDate: string;
  live: boolean;
  status: HomeEventListItem['status'];
  statusLabel: string;
  zeroTime?: string;
  featuredImage?: string;
  latitude: number;
  location: string;
  longitude: number;
}

const DEFAULT_CENTER = { lat: 49.8175, lng: 15.473 };
const DEFAULT_ZOOM = 7;
const DETAIL_ZOOM = 13;
const MAX_BOUNDS_ZOOM = 15;
const MAP_VARIANT: SupportedMapTileMapset = 'outdoor';
const CLUSTER_DISABLE_AT_ZOOM = 18;
const DESKTOP_QUERY = '(min-width: 1024px)';
/** Width reserved for the event list that floats over the map on desktop. */
const DESKTOP_LIST_PADDING = 520;

/**
 * Desaturated base map (AC-04e). Surfaces take the theme tokens; tiles are
 * greyed with CSS filters. Pale grey with white streets (light) and
 * near-black with muted streets (dark) are approximated by the filters; a
 * true street mask needs a styled tile set (see report).
 */
const SURFACE_TOKENS = {
  accentColor: 'var(--ink)',
  backgroundColor: 'var(--background)',
  controlBackground: 'var(--raised)',
  controlBorderColor: 'var(--line)',
  controlColor: 'var(--ink)',
  disabledColor: 'var(--ink-muted)',
  foregroundColor: 'var(--ink)',
  mutedColor: 'var(--ink-muted)',
  popupBackground: 'var(--raised)',
  popupBorderColor: 'var(--line)',
  popupColor: 'var(--ink)',
  tileMask: 'var(--ofeed-event-map-tile-mask, none)',
} as const;

export const OFEED_MAP_THEMES = {
  light: {
    ...SURFACE_TOKENS,
    extends: 'neutral',
    id: 'ofeed-light',
    tileFilter: 'grayscale(1) contrast(0.9) brightness(1.08)',
    tileOpacity: 0.9,
  },
  dark: {
    ...SURFACE_TOKENS,
    extends: 'dark',
    id: 'ofeed-dark',
    tileFilter: 'grayscale(1) invert(1) brightness(0.62) contrast(1.15)',
    tileOpacity: 0.92,
  },
} satisfies Record<'light' | 'dark', MapTheme>;

type MarkerClusterGroupInstance = Leaflet.Layer & {
  addLayer(layer: Leaflet.Layer): MarkerClusterGroupInstance;
  addTo(map: Leaflet.Map): MarkerClusterGroupInstance;
  clearLayers(): MarkerClusterGroupInstance;
  remove(): MarkerClusterGroupInstance;
};

interface MarkerClusterFactoryOptions {
  chunkedLoading?: boolean;
  disableClusteringAtZoom?: number;
  iconCreateFunction?: (cluster: {
    getChildCount(): number;
  }) => Leaflet.DivIcon;
  maxClusterRadius?: number | ((zoom: number) => number);
  showCoverageOnHover?: boolean;
  spiderfyOnMaxZoom?: boolean;
  zoomToBoundsOnClick?: boolean;
}

type LeafletMarkerClusterNamespace = typeof Leaflet & {
  markerClusterGroup?: (
    options?: MarkerClusterFactoryOptions
  ) => MarkerClusterGroupInstance;
};

type LeafletMarkerClusterRuntime = typeof globalThis & {
  L?: LeafletMarkerClusterNamespace;
};

const getMarkerClusterFactory = () =>
  (Leaflet as LeafletMarkerClusterNamespace).markerClusterGroup ??
  (globalThis as LeafletMarkerClusterRuntime).L?.markerClusterGroup;

const addMarkerLayersToMap = (
  map: Leaflet.Map,
  markerLayers: readonly Leaflet.Marker[]
) => {
  markerLayers.forEach(layer => {
    layer.addTo(map);
  });

  return () => {
    markerLayers.forEach(layer => {
      layer.remove();
    });
  };
};

export const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

const normalizeTileLanguage = (value: string | undefined): string => {
  return resolveSupportedMapTileLang(value) ?? 'en';
};

const hasValidCoordinate = (
  value: unknown,
  min: number,
  max: number
): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;

const toMappableEvent = (
  event: HomeEventListItem,
  t: TFunction,
  language: string
): MappableEvent | null => {
  if (
    !hasValidCoordinate(event.latitude, -90, 90) ||
    !hasValidCoordinate(event.longitude, -180, 180)
  ) {
    return null;
  }

  return {
    id: event.id,
    name: event.name,
    date: event.date,
    shortDate: getEventDateParts(event, language)?.short ?? event.date,
    live: event.status === 'LIVE',
    status: event.status,
    statusLabel: t(`Pages.Event.Detail.Status.Primary.${event.status}`),
    ...(event.zeroTime ? { zeroTime: event.zeroTime } : {}),
    location: event.location || '',
    ...(event.featuredImage ? { featuredImage: event.featuredImage } : {}),
    latitude: event.latitude,
    longitude: event.longitude,
  };
};

export const buildEventTooltipHtml = (
  event: MappableEvent,
  detailLabel: string
): string => {
  const imageUrl = resolveFeaturedImageUrl(event.featuredImage);
  const imageMarkup = imageUrl
    ? `<img alt="" class="event-map-tooltip-card__image" loading="lazy" src="${escapeHtml(imageUrl)}" />`
    : '';
  const time = event.zeroTime
    ? ` · ${escapeHtml(formatTimeToHms(event.zeroTime, { dropZeroSeconds: true }))}`
    : '';
  const location = event.location ? ` · ${escapeHtml(event.location)}` : '';
  const statusClass = `event-map-tooltip-card__status event-map-tooltip-card__status--${event.status.toLowerCase()}`;

  return `
    <div class="event-map-tooltip-card">
      ${imageMarkup}
      <div class="event-map-tooltip-card__body">
        <span class="${statusClass}">${escapeHtml(event.statusLabel)}</span>
        <div class="event-map-tooltip-card__title">${escapeHtml(event.name)}</div>
        <div class="event-map-tooltip-card__meta"><span class="tabular">${escapeHtml(event.date)}${time}</span>${location}</div>
        <div class="event-map-tooltip-card__action">${escapeHtml(detailLabel)} →</div>
      </div>
    </div>
  `.trim();
};

/**
 * Round dot with a contrasting ring; LIVE uses the live colour; the selected
 * event becomes a larger ring marker labelled with its name (AC-04e).
 */
export const buildEventMarkerIcon = (
  event: MappableEvent,
  selected: boolean,
  liveLabel: string
) => {
  const label = selected
    ? event.name
    : event.live
      ? `${liveLabel} · ${event.shortDate}`
      : event.shortDate;
  const classes = [
    'event-map-marker',
    event.live ? 'event-map-marker--live' : '',
    selected ? 'event-map-marker--selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const size = selected ? 30 : 16;

  return divIcon({
    className: 'event-map-marker-wrapper',
    html: `<span class="${classes}"><span class="event-map-marker__label">${escapeHtml(label)}</span><span class="event-map-marker__dot"></span></span>`,
    iconAnchor: [size / 2, size / 2],
    iconSize: [size, size],
  });
};

export const buildClusterIcon = (count: number) =>
  divIcon({
    className: 'event-map-cluster-icon-wrapper',
    html: `<span class="event-map-cluster-icon tabular">${count}</span>`,
    iconAnchor: [17, 17],
    iconSize: [34, 34],
  });

const userLocationIcon = () =>
  divIcon({
    className: 'event-map-user-wrapper',
    html: '<span class="event-map-user"></span>',
    iconAnchor: [22, 22],
    iconSize: [44, 44],
  });

const isDesktop = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(DESKTOP_QUERY).matches;

/** Keeps markers clear of the floating list (left) and the map controls. */
export const getFitBoundsOptions = (
  desktop: boolean
): Leaflet.FitBoundsOptions => ({
  animate: false,
  maxZoom: MAX_BOUNDS_ZOOM,
  paddingTopLeft: [desktop ? DESKTOP_LIST_PADDING : 32, desktop ? 96 : 48],
  paddingBottomRight: [desktop ? 80 : 48, desktop ? 96 : 64],
});

const fitToPoints = (map: Leaflet.Map, points: readonly MapPoint[]) => {
  map.fitBounds(
    points.map(({ lat, lng }) => [lat, lng] as [number, number]),
    getFitBoundsOptions(isDesktop())
  );
};

function FitMapToEvents({ points }: { points: readonly MapPoint[] }) {
  const map = useLeafletMap();
  const hasHandledInitialPointsRef = useRef(false);

  useEffect(() => {
    if (points.length < 2) {
      return;
    }

    if (!hasHandledInitialPointsRef.current) {
      hasHandledInitialPointsRef.current = true;
      return;
    }

    fitToPoints(map, points);
  }, [map, points]);

  return null;
}

function InitializeMapViewport({
  onReady,
  points,
}: {
  onReady: () => void;
  points: readonly MapPoint[];
}) {
  const map = useLeafletMap();

  useLayoutEffect(() => {
    if (points.length > 1) {
      fitToPoints(map, points);
    }

    onReady();
  }, [map, onReady, points]);

  return null;
}

function EventMarkersLayer({
  clusteringEnabled,
  events,
  selectedId,
  t,
}: {
  clusteringEnabled: boolean;
  events: readonly MappableEvent[];
  selectedId: string | null;
  t: TFunction;
}) {
  const map = useLeafletMap();
  const navigate = useNavigate();
  const markersRef = useRef(new Map<string, Leaflet.Marker>());
  const selectedIdRef = useRef(selectedId);
  const liveLabel = t('Pages.Event.Detail.Status.Primary.LIVE');
  const detailLabel = t('Pages.Home.Hero.EventDetail');

  useEffect(() => {
    const markerLayers = events.map(event => {
      const markerLayer = marker([event.latitude, event.longitude], {
        icon: buildEventMarkerIcon(
          event,
          event.id === selectedIdRef.current,
          liveLabel
        ),
        keyboard: true,
        riseOnHover: true,
        title: event.name,
        ...(event.live ? { zIndexOffset: 500 } : {}),
      });

      markerLayer.bindTooltip(buildEventTooltipHtml(event, detailLabel), {
        className: 'event-map-tooltip',
        direction: 'top',
        offset: [0, -14],
        opacity: 1,
      });

      markerLayer.on('click', () => {
        const eventPath = PATHNAMES.eventDetail(event.id);
        void navigate({ params: eventPath.params, to: eventPath.to });
      });

      markersRef.current.set(event.id, markerLayer);
      return markerLayer;
    });
    const markers = markersRef.current;

    const cleanupMarkers = () => {
      markers.clear();
    };

    const shouldCluster = clusteringEnabled && events.length > 1;
    const markerClusterFactory = shouldCluster
      ? getMarkerClusterFactory()
      : undefined;

    if (markerClusterFactory) {
      let clusterGroup: MarkerClusterGroupInstance | undefined;
      try {
        clusterGroup = markerClusterFactory({
          chunkedLoading: true,
          disableClusteringAtZoom: CLUSTER_DISABLE_AT_ZOOM,
          iconCreateFunction: cluster =>
            buildClusterIcon(cluster.getChildCount()),
          maxClusterRadius: currentZoom => (currentZoom >= 12 ? 36 : 52),
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          zoomToBoundsOnClick: true,
        });
      } catch {
        clusterGroup = undefined;
      }

      if (clusterGroup) {
        const group = clusterGroup;
        markerLayers.forEach(layer => {
          group.addLayer(layer);
        });
        group.addTo(map);

        return () => {
          group.clearLayers();
          group.remove();
          cleanupMarkers();
        };
      }
    }

    const removeMarkers = addMarkerLayersToMap(map, markerLayers);
    return () => {
      removeMarkers();
      cleanupMarkers();
    };
  }, [clusteringEnabled, detailLabel, events, liveLabel, map, navigate]);

  // Swap only the icons whose selection changed (list hover/focus).
  useEffect(() => {
    const previousId = selectedIdRef.current;
    selectedIdRef.current = selectedId;
    for (const id of [previousId, selectedId]) {
      if (!id) continue;
      const markerLayer = markersRef.current.get(id);
      const event = events.find(entry => entry.id === id);
      if (!markerLayer || !event) continue;
      markerLayer.setIcon(
        buildEventMarkerIcon(event, id === selectedId, liveLabel)
      );
      markerLayer.setZIndexOffset(
        id === selectedId ? 1000 : event.live ? 500 : 0
      );
    }
  }, [events, liveLabel, selectedId]);

  return null;
}

function UserLocationLayer({ position }: { position: MapPoint | null }) {
  const map = useLeafletMap();

  useEffect(() => {
    if (!position) return;
    const layer = marker([position.lat, position.lng], {
      icon: userLocationIcon(),
      interactive: false,
      keyboard: false,
    }).addTo(map);
    map.setView([position.lat, position.lng], Math.max(map.getZoom(), 11));
    return () => {
      layer.remove();
    };
  }, [map, position]);

  return null;
}

const controlButtonClassName =
  'flex size-10 items-center justify-center text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50';

export const EventMapView = ({ events, t }: EventMapViewProps) => {
  const { resolvedTheme } = useTheme();
  const language = i18n.resolvedLanguage ?? i18n.language;
  const tileLanguage = normalizeTileLanguage(language);
  const mapTheme =
    resolvedTheme === 'dark' ? OFEED_MAP_THEMES.dark : OFEED_MAP_THEMES.light;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [areaBounds, setAreaBounds] = useState<GeoBoundsLike | null>(null);
  const [mapInstance, setMapInstance] = useState<Leaflet.Map | null>(null);
  const [userPosition, setUserPosition] = useState<MapPoint | null>(null);
  const [locateState, setLocateState] = useState<'idle' | 'loading' | 'error'>(
    'idle'
  );

  const mapEvents = useMemo(() => {
    // LIVE markers first so they render on top and are listed first.
    const { live, other } = splitLiveEvents(events);
    return [...live, ...other]
      .map(event => toMappableEvent(event, t, language))
      .filter((event): event is MappableEvent => event !== null);
  }, [events, language, t]);

  const listEvents = useMemo(() => {
    const { live, other } = splitLiveEvents(
      filterEventsInBounds(events, areaBounds)
    );
    return [...live, ...other];
  }, [areaBounds, events]);

  const boundsPoints = useMemo(
    () =>
      mapEvents.map(({ latitude, longitude }) => ({
        lat: latitude,
        lng: longitude,
      })),
    [mapEvents]
  );

  const provider = useMemo(
    () =>
      createProxiedMapyProvider({
        language: tileLanguage,
        variant: MAP_VARIANT,
      }),
    [tileLanguage]
  );

  const singleEvent = mapEvents.length === 1 ? mapEvents[0] : null;
  const mapCenter = singleEvent
    ? {
        lat: singleEvent.latitude,
        lng: singleEvent.longitude,
      }
    : DEFAULT_CENTER;
  const mapZoom = singleEvent ? DETAIL_ZOOM : DEFAULT_ZOOM;
  const mapInstanceKey = `${tileLanguage}:${mapTheme.id}`;
  const shouldDelayTileLayer = boundsPoints.length > 1;
  const [isTileLayerReady, setIsTileLayerReady] =
    useState(!shouldDelayTileLayer);
  const [tileAccessStatus, setTileAccessStatus] = useState<
    'loading' | 'ready' | 'error'
  >(USE_SAME_ORIGIN_MAP_TILE_ACCESS ? 'loading' : 'ready');
  const [clusterPluginReady, setClusterPluginReady] = useState(false);

  useEffect(() => {
    setIsTileLayerReady(!shouldDelayTileLayer);
  }, [mapInstanceKey]);

  useEffect(() => {
    if (!USE_SAME_ORIGIN_MAP_TILE_ACCESS) {
      setTileAccessStatus('ready');
      return;
    }

    const abortController = new AbortController();
    let isActive = true;

    setTileAccessStatus('loading');

    void fetch(MAP_TILE_SESSION_URL, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: abortController.signal,
    })
      .then(response => {
        if (!response.ok) {
          throw new Error(
            `Map tile session bootstrap failed: ${response.status}`
          );
        }

        if (isActive) {
          setTileAccessStatus('ready');
        }
      })
      .catch(() => {
        if (abortController.signal.aborted || !isActive) {
          return;
        }

        setTileAccessStatus('error');
      });

    return () => {
      isActive = false;
      abortController.abort();
    };
  }, []);

  useEffect(() => {
    let isActive = true;

    void loadLeafletMarkerCluster()
      .then(() => {
        if (isActive) {
          setClusterPluginReady(Boolean(getMarkerClusterFactory()));
        }
      })
      .catch(() => {
        if (isActive) {
          setClusterPluginReady(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, []);

  const handleViewportInitialized = useCallback(() => {
    setIsTileLayerReady(true);
  }, []);

  const handleSearchArea = () => {
    if (!mapInstance) return;
    const bounds = mapInstance.getBounds();
    setAreaBounds({
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    });
  };

  const handleLocate = () => {
    if (!('geolocation' in navigator)) {
      setLocateState('error');
      return;
    }
    setLocateState('loading');
    // The position stays in the browser: it only centres the map.
    navigator.geolocation.getCurrentPosition(
      position => {
        setUserPosition({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setLocateState('idle');
      },
      () => {
        setLocateState('error');
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 }
    );
  };

  const canRenderMapTiles = isTileLayerReady && tileAccessStatus === 'ready';
  const showTileSessionOverlay =
    USE_SAME_ORIGIN_MAP_TILE_ACCESS && tileAccessStatus === 'loading';
  const showTileSessionError =
    USE_SAME_ORIGIN_MAP_TILE_ACCESS && tileAccessStatus === 'error';

  return (
    <div
      data-testid="event-map-view"
      className="event-map-view relative -mx-4 md:-mx-8 lg:mx-0 lg:-mt-14 lg:h-[55dvh] lg:min-h-[440px]"
    >
      <div className="relative isolate h-[35dvh] min-h-[240px] lg:absolute lg:inset-0 lg:h-auto lg:min-h-0">
        <LeafletMap
          key={mapInstanceKey}
          center={mapCenter}
          className="h-full w-full"
          mapOptions={{ zoomControl: false }}
          theme={mapTheme}
          whenReady={setMapInstance}
          zoom={mapZoom}
        >
          {!isTileLayerReady ? (
            <InitializeMapViewport
              onReady={handleViewportInitialized}
              points={boundsPoints}
            />
          ) : null}
          {canRenderMapTiles ? (
            <MapTileLayer
              provider={provider}
              tileErrorFallback={
                <p
                  role="status"
                  className="absolute top-14 right-4 max-w-xs rounded-md border border-line bg-raised px-3 py-2 text-sm text-ink-muted shadow-sm lg:top-32 lg:right-4"
                >
                  {t('Pages.Home.Infinite.MapTileUnavailable')}
                </p>
              }
            />
          ) : null}
          {canRenderMapTiles && boundsPoints.length > 1 ? (
            <FitMapToEvents points={boundsPoints} />
          ) : null}
          {canRenderMapTiles ? (
            <EventMarkersLayer
              clusteringEnabled={clusterPluginReady}
              events={mapEvents}
              selectedId={selectedId}
              t={t}
            />
          ) : null}
          <UserLocationLayer position={userPosition} />
        </LeafletMap>
        {showTileSessionOverlay ? (
          <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/70">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : null}
        {showTileSessionError ? (
          <div className="absolute inset-0 z-[400] flex items-center justify-center bg-background/80 px-6 text-center">
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('Pages.Home.Infinite.MapTileUnavailable', {
                defaultValue:
                  'Map background is temporarily unavailable. Please reload the page and try again.',
              })}
            </p>
          </div>
        ) : null}
      </div>

      {/* Map controls: zoom, locate, search this area (outside the masked layer). */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[500] h-[35dvh] min-h-[240px] lg:bottom-0 lg:h-auto lg:min-h-0">
        <div className="pointer-events-auto absolute right-4 bottom-10 flex flex-col overflow-hidden rounded-md border border-line bg-raised shadow-sm lg:right-4">
          <button
            type="button"
            aria-label={t('Pages.Home.Infinite.MapZoomIn')}
            className={controlButtonClassName}
            disabled={!mapInstance}
            onClick={() => mapInstance?.zoomIn()}
          >
            <Plus aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label={t('Pages.Home.Infinite.MapZoomOut')}
            className={cn(controlButtonClassName, 'border-t border-line')}
            disabled={!mapInstance}
            onClick={() => mapInstance?.zoomOut()}
          >
            <Minus aria-hidden className="size-4" />
          </button>
          <button
            type="button"
            aria-label={t('Pages.Home.Map.Locate')}
            className={cn(controlButtonClassName, 'border-t border-line')}
            disabled={locateState === 'loading'}
            onClick={handleLocate}
          >
            {locateState === 'loading' ? (
              <Loader2 aria-hidden className="size-4 animate-spin" />
            ) : (
              <LocateFixed aria-hidden className="size-4" />
            )}
          </button>
        </div>
        <div className="pointer-events-auto absolute bottom-10 left-1/2 flex -translate-x-1/2 items-center gap-2 lg:left-[calc(50%+220px)]">
          <button
            type="button"
            onClick={handleSearchArea}
            disabled={!mapInstance}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line bg-raised px-4 text-sm font-semibold whitespace-nowrap shadow-sm transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Search aria-hidden className="size-4" />
            {t('Pages.Home.Map.SearchArea')}
          </button>
        </div>
        <p
          aria-live="polite"
          className="pointer-events-auto absolute top-4 right-4 max-w-xs rounded-md border border-line bg-raised px-3 py-2 text-xs text-ink-muted empty:hidden lg:top-20 lg:right-4"
        >
          {locateState === 'error' ? t('Pages.Home.Map.LocateError') : ''}
        </p>
      </div>

      {/* Event list: on the page background, over the faded map edge (desktop). */}
      <div className="relative z-[450] px-4 pt-4 md:px-8 lg:absolute lg:top-20 lg:bottom-6 lg:left-0 lg:w-[440px] lg:overflow-y-auto lg:px-0 lg:pt-0">
        {areaBounds ? (
          <div className="flex items-center justify-between gap-3 border-b border-line py-2 text-sm">
            <span className="tabular text-ink-muted">
              {t('Pages.Home.Infinite.EventsCount', {
                count: listEvents.length,
              })}
            </span>
            <button
              type="button"
              onClick={() => setAreaBounds(null)}
              className="inline-flex items-center gap-1 rounded-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden className="size-3.5" />
              {t('Pages.Home.Map.ShowAll')}
            </button>
          </div>
        ) : null}
        <ul aria-label={t('Pages.Home.Map.ListLabel')}>
          {listEvents.map(event => (
            <li key={event.id}>
              <EventRow
                event={event}
                t={t}
                dateVariant="month"
                showEntries={false}
                organizer={false}
                onHighlight={setSelectedId}
                className={cn(
                  'px-2',
                  selectedId === event.id ? 'bg-surface' : undefined
                )}
              />
            </li>
          ))}
        </ul>
        {mapEvents.length === 0 ? (
          <p className="py-4 text-xs text-muted-foreground">
            {t('Pages.Home.Infinite.MapNoCoordinates', {
              defaultValue:
                'No events with valid coordinates are available for map view.',
            })}
          </p>
        ) : null}
        {areaBounds && listEvents.length === 0 ? (
          <div className="py-4">
            <EventsEmptyIllustration className="mb-3 max-w-[240px]" />
            <p className="text-center text-sm text-ink-muted">
              {t('Pages.Home.Infinite.NoEventsHint')}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
