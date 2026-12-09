import type * as Leaflet from 'leaflet';
import { useEffect } from 'react';
import { useLeafletMap } from 'react-mapy';

/**
 * Fades the raster tiles under the desktop event list (AC-04e) without
 * touching markers, attribution or controls.
 *
 * The mask lives on Leaflet's tile pane, which moves with the map while
 * panning. The pane's box is therefore re-sized on every move so that it
 * always covers the visible viewport: transparent borders extend it towards
 * negative layer coordinates while the content box (the containing block of
 * the tile layers) stays at layer 0,0, so tiles do not shift. The mask itself
 * is positioned at the viewport origin in layer coordinates.
 *
 * Replaces react-mapy's `tileMask` theme option, which only moves the mask
 * position and leaves the pane box behind, so panned areas render unmasked.
 */
const MASK_IMAGE = 'var(--ofeed-event-map-tile-mask, none)';

const STYLE_PROPERTIES = [
  'box-sizing',
  'border-style',
  'border-color',
  'border-width',
  'left',
  'top',
  'width',
  'height',
  'pointer-events',
  'mask-image',
  'mask-repeat',
  'mask-origin',
  'mask-clip',
  'mask-size',
  'mask-position',
  '-webkit-mask-image',
  '-webkit-mask-repeat',
  '-webkit-mask-origin',
  '-webkit-mask-clip',
  '-webkit-mask-size',
  '-webkit-mask-position',
] as const;

const setMaskProperty = (
  style: CSSStyleDeclaration,
  property: string,
  value: string
) => {
  style.setProperty(`-webkit-${property}`, value);
  style.setProperty(property, value);
};

const syncTileFade = (map: Leaflet.Map, pane: HTMLElement) => {
  const { x: width, y: height } = map.getSize();
  // Viewport top-left corner expressed in tile pane (layer) coordinates.
  const origin = map.containerPointToLayerPoint([0, 0]);
  const extendLeft = Math.max(0, -origin.x);
  const extendTop = Math.max(0, -origin.y);
  const { style } = pane;

  style.setProperty('border-width', `${extendTop}px 0px 0px ${extendLeft}px`);
  style.setProperty('left', `${-extendLeft}px`);
  style.setProperty('top', `${-extendTop}px`);
  style.setProperty('width', `${Math.max(0, origin.x + width)}px`);
  style.setProperty('height', `${Math.max(0, origin.y + height)}px`);
  setMaskProperty(style, 'mask-size', `${width}px ${height}px`);
  setMaskProperty(style, 'mask-position', `${origin.x}px ${origin.y}px`);
};

export function EventMapTileFade() {
  const map = useLeafletMap();

  useEffect(() => {
    const pane = map.getPane('tilePane');
    if (!pane) {
      return;
    }

    const { style } = pane;
    const previous = STYLE_PROPERTIES.map(name => ({
      name,
      value: style.getPropertyValue(name),
      priority: style.getPropertyPriority(name),
    }));

    style.setProperty('box-sizing', 'content-box');
    style.setProperty('border-style', 'solid');
    style.setProperty('border-color', 'transparent');
    style.setProperty('pointer-events', 'none');
    setMaskProperty(style, 'mask-image', MASK_IMAGE);
    setMaskProperty(style, 'mask-repeat', 'no-repeat');
    // Position the mask from layer 0,0 (padding box) but clip to the whole
    // border box, which spans the visible viewport.
    setMaskProperty(style, 'mask-origin', 'padding-box');
    setMaskProperty(style, 'mask-clip', 'border-box');

    const sync = () => syncTileFade(map, pane);
    sync();
    map.on('move zoom viewreset resize', sync);

    return () => {
      map.off('move zoom viewreset resize', sync);
      for (const { name, value, priority } of previous) {
        if (value) {
          style.setProperty(name, value, priority);
        } else {
          style.removeProperty(name);
        }
      }
    };
  }, [map]);

  return null;
}
