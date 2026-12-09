import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventMapTileFade } from '@/pages/Home/EventMapTileFade';

type Handler = () => void;

const { fakeMap, tilePane, handlers, origin } = vi.hoisted(() => {
  const tilePane = document.createElement('div');
  const handlers = new Map<string, () => void>();
  const origin = { x: 0, y: 0 };
  const fakeMap = {
    getPane: vi.fn((): HTMLElement | undefined => tilePane),
    getSize: vi.fn(() => ({ x: 1000, y: 500 })),
    containerPointToLayerPoint: vi.fn(() => ({ ...origin })),
    on: vi.fn((events: string, handler: () => void) => {
      for (const name of events.split(' ')) handlers.set(name, handler);
    }),
    off: vi.fn((events: string) => {
      for (const name of events.split(' ')) handlers.delete(name);
    }),
  };
  return { fakeMap, tilePane, handlers, origin };
});

vi.mock('react-mapy', () => ({ useLeafletMap: () => fakeMap }));

const fire = (name: string) => {
  const handler: Handler | undefined = handlers.get(name);
  if (!handler) throw new Error(`No handler registered for ${name}`);
  handler();
};

describe('EventMapTileFade', () => {
  beforeEach(() => {
    tilePane.removeAttribute('style');
    handlers.clear();
    origin.x = 0;
    origin.y = 0;
  });

  it('masks the tile pane over the viewport before any pan', () => {
    render(<EventMapTileFade />);

    expect(tilePane.style.getPropertyValue('mask-image')).toBe(
      'var(--ofeed-event-map-tile-mask, none)'
    );
    expect(tilePane.style.getPropertyValue('mask-size')).toBe('1000px 500px');
    expect(tilePane.style.getPropertyValue('mask-position')).toBe('0px 0px');
    expect(tilePane.style.width).toBe('1000px');
    expect(tilePane.style.height).toBe('500px');
    expect(tilePane.style.left).toBe('0px');
    expect(tilePane.style.top).toBe('0px');
  });

  it('keeps the pane box over the viewport after panning either way', () => {
    render(<EventMapTileFade />);

    // Dragging the map left/up: viewport moves to positive layer coordinates.
    origin.x = 200;
    origin.y = 120;
    fire('move');
    expect(tilePane.style.width).toBe('1200px');
    expect(tilePane.style.height).toBe('620px');
    expect(tilePane.style.left).toBe('0px');
    expect(tilePane.style.getPropertyValue('mask-position')).toBe(
      '200px 120px'
    );

    // Dragging right/down: viewport moves to negative layer coordinates and
    // transparent borders extend the box without shifting the tiles.
    origin.x = -300;
    origin.y = -80;
    fire('move');
    expect(tilePane.style.borderWidth).toBe('80px 0px 0px 300px');
    expect(tilePane.style.left).toBe('-300px');
    expect(tilePane.style.top).toBe('-80px');
    expect(tilePane.style.width).toBe('700px');
    expect(tilePane.style.height).toBe('420px');
    expect(tilePane.style.getPropertyValue('mask-position')).toBe(
      '-300px -80px'
    );
  });

  it('restores the pane styles on unmount', () => {
    const { unmount } = render(<EventMapTileFade />);
    unmount();

    expect(fakeMap.off).toHaveBeenCalled();
    expect(tilePane.getAttribute('style') ?? '').toBe('');
  });
});
