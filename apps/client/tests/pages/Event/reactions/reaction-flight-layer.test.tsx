import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FLIGHT_DURATION_MS,
  ReactionFlightLayer,
  opacityKeyframes,
  transformKeyframes,
  type Flight,
} from '@/pages/Event/reactions/ReactionFlightLayer';

const originalAnimate = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'animate'
);

// jsdom has no Web Animations API, so define (and later restore) `animate` explicitly.
function stubAnimate(implementation: (() => Animation) | undefined) {
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    value: implementation,
    configurable: true,
    writable: true,
  });
}

describe('flight keyframes', () => {
  it('rises 160 px with ±16 px sine drift and scale 0.6 → 1.15 → 1 → 0.9', () => {
    const frames = transformKeyframes();
    expect(frames[0]?.transform).toBe(
      'translate3d(0.00px, 0.00px, 0) scale(0.600)'
    );
    expect(frames.at(-1)?.transform).toContain('-160.00px');
    expect(frames.at(-1)?.transform).toContain('scale(0.900)');
    const drifts = frames.map(f =>
      Number(/translate3d\((-?[\d.]+)px/.exec(String(f.transform))?.[1])
    );
    expect(Math.max(...drifts)).toBeLessThanOrEqual(16);
    expect(Math.min(...drifts)).toBeGreaterThanOrEqual(-16);
    expect(frames.some(f => String(f.transform).includes('scale(1.150)'))).toBe(
      true
    );
  });

  it('only animates transform and opacity', () => {
    const properties = new Set(
      [...transformKeyframes(), ...opacityKeyframes()].flatMap(f =>
        Object.keys(f).filter(k => k !== 'offset')
      )
    );
    expect([...properties].sort()).toEqual(['opacity', 'transform']);
  });

  it('fades in over 120 ms and out over the last 400 ms', () => {
    const [start, fadedIn, fadeStart, end] = opacityKeyframes() as [
      Keyframe,
      Keyframe,
      Keyframe,
      Keyframe,
    ];
    expect(start.opacity).toBe(0);
    expect(fadedIn.offset).toBeCloseTo(120 / FLIGHT_DURATION_MS);
    expect(fadeStart.offset).toBeCloseTo(1 - 400 / FLIGHT_DURATION_MS);
    expect(end.opacity).toBe(0);
  });
});

describe('ReactionFlightLayer', () => {
  afterEach(() => {
    cleanup();
    if (originalAnimate)
      Object.defineProperty(HTMLElement.prototype, 'animate', originalAnimate);
    else delete (HTMLElement.prototype as { animate?: unknown }).animate;
  });
  const flight = (id: number, n = 1): Flight => ({
    id,
    reaction: 'fire',
    n,
    x: 10,
    y: 20,
  });

  it('is decorative: aria-hidden and not interactive', () => {
    stubAnimate(
      () =>
        ({
          finished: new Promise(() => undefined),
          cancel: vi.fn(),
        }) as unknown as Animation
    );
    render(<ReactionFlightLayer flights={[flight(1)]} onDone={vi.fn()} />);
    const layer = document.body.querySelector(
      '[aria-hidden="true"].pointer-events-none'
    );
    expect(layer).not.toBeNull();
  });

  it('merges a burst into ×N', () => {
    stubAnimate(
      () =>
        ({
          finished: new Promise(() => undefined),
          cancel: vi.fn(),
        }) as unknown as Animation
    );
    render(<ReactionFlightLayer flights={[flight(1, 4)]} onDone={vi.fn()} />);
    expect(document.body.textContent).toContain('×4');
  });

  it('finishes immediately where the Web Animations API is unavailable', () => {
    stubAnimate(undefined);
    const onDone = vi.fn();
    render(<ReactionFlightLayer flights={[flight(7)]} onDone={onDone} />);
    expect(onDone).toHaveBeenCalledWith(7);
  });
});
