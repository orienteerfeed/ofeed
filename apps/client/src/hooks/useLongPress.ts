import { useCallback, useEffect, useRef } from 'react';
import type {
  PointerEvent as ReactPointerEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';

export const LONG_PRESS_DELAY_MS = 450;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 8;

export interface LongPressPoint {
  x: number;
  y: number;
}

export interface LongPressOptions {
  delayMs?: number;
  moveTolerancePx?: number;
}

export interface LongPressHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
}

/**
 * Gesture controller shared by many rows: `bind(callback)` returns handlers for one row, while a
 * single timer tracks the active press. Movement beyond the tolerance before the delay cancels
 * (the user is scrolling) and the native context menu is suppressed.
 */
export function useLongPress({
  delayMs = LONG_PRESS_DELAY_MS,
  moveTolerancePx = LONG_PRESS_MOVE_TOLERANCE_PX,
}: LongPressOptions = {}) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<LongPressPoint | null>(null);

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const bind = useCallback(
    (
      onLongPress: (point: LongPressPoint, event: PointerEventInit) => void
    ): LongPressHandlers => ({
      onPointerDown: event => {
        // Mouse users get the summary button and menu; only touch and pen long-press.
        if (event.pointerType === 'mouse' || !event.isPrimary) return;
        cancel();
        const point = { x: event.clientX, y: event.clientY };
        origin.current = point;
        const pointerId = event.pointerId;
        timer.current = setTimeout(() => {
          timer.current = null;
          onLongPress(point, { pointerId });
        }, delayMs);
      },
      onPointerMove: event => {
        const start = origin.current;
        if (!start || !timer.current) return;
        if (
          Math.hypot(event.clientX - start.x, event.clientY - start.y) >
          moveTolerancePx
        )
          cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: event => event.preventDefault(),
    }),
    [cancel, delayMs, moveTolerancePx]
  );

  return { bind, cancel };
}
