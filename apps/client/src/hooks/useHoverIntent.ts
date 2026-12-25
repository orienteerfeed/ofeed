import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export const HOVER_INTENT_DELAY_MS = 600;
export const HOVER_INTENT_TOLERANCE_PX = 8;

export interface HoverIntentPoint {
  x: number;
  y: number;
}

export interface HoverIntentOptions {
  delayMs?: number;
  tolerancePx?: number;
}

export interface HoverIntentHandlers {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
}

/**
 * Mouse-only "dwell" detector shared by many elements: `bind(callback)` returns handlers for one
 * element while a single timer tracks the active hover. The callback fires once the pointer has
 * rested (moved less than the tolerance) for the delay. Moving further restarts the dwell, leaving
 * cancels it, and touch/pen input is ignored (touch uses long-press instead).
 */
export function useHoverIntent({
  delayMs = HOVER_INTENT_DELAY_MS,
  tolerancePx = HOVER_INTENT_TOLERANCE_PX,
}: HoverIntentOptions = {}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<HoverIntentPoint | null>(null);

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const bind = useCallback(
    (
      onIntent: (element: HTMLElement, point: HoverIntentPoint) => void
    ): HoverIntentHandlers => {
      const arm = (event: ReactPointerEvent<HTMLElement>) => {
        cancel();
        const element = event.currentTarget;
        const point = { x: event.clientX, y: event.clientY };
        origin.current = point;
        timer.current = setTimeout(() => {
          timer.current = null;
          // Fire once per hover: a new enter is required to arm again.
          origin.current = null;
          onIntent(element, point);
        }, delayMs);
      };
      return {
        onPointerEnter: event => {
          if (event.pointerType === 'mouse') arm(event);
        },
        onPointerMove: event => {
          if (event.pointerType !== 'mouse' || !origin.current) return;
          const moved = Math.hypot(
            event.clientX - origin.current.x,
            event.clientY - origin.current.y
          );
          if (moved > tolerancePx) arm(event);
        },
        onPointerLeave: cancel,
      };
    },
    [cancel, delayMs, tolerancePx]
  );

  return { bind, cancel };
}
