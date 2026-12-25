import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { REACTION_IMAGES, type ReactionKey } from './reactions';

export const FLIGHT_DURATION_MS = 1500;
export const MAX_CONCURRENT_FLIGHTS = 12;
const RISE_PX = 160;
const DRIFT_PX = 16;
// 20 steps put the spec's scale peak (offset 0.2) and settle point (0.5) exactly on keyframes.
const STEPS = 20;
const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export interface Flight {
  id: number;
  reaction: ReactionKey;
  /** Burst size; more than one is rendered as "×N". */
  n: number;
  x: number;
  y: number;
}

/** Transform keyframes: rise, sine drift and scale 0.6 → 1.15 → 1 → 0.9 (transform only). */
export function transformKeyframes(): Keyframe[] {
  return Array.from({ length: STEPS + 1 }, (_, index) => {
    const offset = index / STEPS;
    const scale =
      offset <= 0.2
        ? 0.6 + (0.55 * offset) / 0.2
        : offset <= 0.5
          ? 1.15 - (0.15 * (offset - 0.2)) / 0.3
          : 1 - (0.1 * (offset - 0.5)) / 0.5;
    const drift = DRIFT_PX * Math.sin(2 * Math.PI * offset);
    return {
      offset,
      transform: `translate3d(${drift.toFixed(2)}px, ${(-RISE_PX * offset).toFixed(2)}px, 0) scale(${scale.toFixed(3)})`,
    };
  });
}

/** Opacity in real time (120 ms in, last 400 ms out), independent of the transform easing. */
export function opacityKeyframes(): Keyframe[] {
  return [
    { offset: 0, opacity: 0 },
    { offset: 120 / FLIGHT_DURATION_MS, opacity: 1 },
    { offset: 1 - 400 / FLIGHT_DURATION_MS, opacity: 1 },
    { offset: 1, opacity: 0 },
  ];
}

function FlightItem({
  flight,
  onDone,
}: {
  flight: Flight;
  onDone: (id: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof element.animate !== 'function') {
      onDone(flight.id);
      return;
    }
    const move = element.animate(transformKeyframes(), {
      duration: FLIGHT_DURATION_MS,
      easing: EASING,
      fill: 'forwards',
    });
    const fade = element.animate(opacityKeyframes(), {
      duration: FLIGHT_DURATION_MS,
      easing: 'linear',
      fill: 'forwards',
    });
    Promise.all([move.finished, fade.finished]).then(
      () => onDone(flight.id),
      // Cancelled by unmount; nothing left to clean up.
      () => undefined
    );
    return () => {
      move.cancel();
      fade.cancel();
    };
  }, [flight.id, onDone]);
  return (
    <div
      ref={ref}
      className="absolute flex items-center gap-0.5 opacity-0 will-change-transform"
      style={{ left: flight.x, top: flight.y }}
    >
      <img
        src={REACTION_IMAGES[flight.reaction]}
        alt=""
        width={28}
        height={28}
        draggable={false}
      />
      {flight.n > 1 ? (
        <span className="rounded-full bg-background/90 px-1 text-xs font-bold tabular-nums">
          ×{flight.n}
        </span>
      ) : null}
    </div>
  );
}

/** Decorative overlay: pointer-transparent and hidden from assistive technology. */
export function ReactionFlightLayer({
  flights,
  onDone,
}: {
  flights: readonly Flight[];
  onDone: (id: number) => void;
}) {
  if (!flights.length) return null;
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60] overflow-hidden"
    >
      {flights.map(flight => (
        <FlightItem key={flight.id} flight={flight} onDone={onDone} />
      ))}
    </div>,
    document.body
  );
}
