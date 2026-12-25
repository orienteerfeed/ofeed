import { Link } from '@tanstack/react-router';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { REACTION_IMAGES, type ReactionKey } from './reactions';

export const PICKER_MARGIN_PX = 8;
const GAP_PX = 14;

export interface PickerPoint {
  x: number;
  y: number;
}

/** Keeps the popup fully inside the viewport (320 px safe); flips below when there is no room above. */
export function placePicker(
  anchor: PickerPoint,
  size: { width: number; height: number },
  viewport: { width: number; height: number }
) {
  const left = Math.min(
    Math.max(anchor.x - size.width / 2, PICKER_MARGIN_PX),
    Math.max(PICKER_MARGIN_PX, viewport.width - size.width - PICKER_MARGIN_PX)
  );
  const above = anchor.y - size.height - GAP_PX;
  const top =
    above >= PICKER_MARGIN_PX
      ? above
      : Math.min(
          anchor.y + GAP_PX,
          Math.max(
            PICKER_MARGIN_PX,
            viewport.height - size.height - PICKER_MARGIN_PX
          )
        );
  return { left, top };
}

export interface ReactionPickerProps {
  anchor: PickerPoint;
  options: readonly ReactionKey[];
  current: ReactionKey | null;
  title: string;
  labelFor: (key: ReactionKey) => string;
  /** Slide-to-choose while the finger that opened the popup is still down. */
  slide: boolean;
  /** When set, the viewer must sign in first; options are replaced by this message. */
  signInMessage?: { text: string; action: string } | undefined;
  onSelect: (key: ReactionKey) => void;
  onClose: () => void;
}

export function ReactionPicker({
  anchor,
  options,
  current,
  title,
  labelFor,
  slide,
  signInMessage,
  onSelect,
  onClose,
}: ReactionPickerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  // Slide mode lasts until the opening finger lifts; the picker then stays open for taps.
  const [sliding, setSliding] = useState(slide);
  const [active, setActive] = useState(() =>
    Math.max(0, current ? options.indexOf(current) : 0)
  );

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    setPosition(
      placePicker(
        anchor,
        { width: rect.width, height: rect.height },
        { width: window.innerWidth, height: window.innerHeight }
      )
    );
  }, [anchor, options.length, signInMessage]);

  // Focus only once the popup is positioned: while it is still `visibility: hidden`, focus()
  // is a silent no-op and keyboard users would stay on the opener.
  const positioned = position !== null;
  useEffect(() => {
    if (!positioned || sliding || signInMessage) return;
    ref.current
      ?.querySelector<HTMLButtonElement>('[data-active="true"]')
      ?.focus();
  }, [positioned, sliding, signInMessage]);

  // Slide to choose, release to send. While the opening finger is down, block page scroll.
  const choose = useCallback((x: number, y: number) => {
    const option = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>('[data-reaction-option]');
    return option?.dataset.reactionOption as ReactionKey | undefined;
  }, []);
  useEffect(() => {
    if (!sliding || signInMessage) return;
    const onMove = (event: PointerEvent) => {
      const key = choose(event.clientX, event.clientY);
      if (key) setActive(options.indexOf(key));
    };
    const onUp = (event: PointerEvent) => {
      const key = choose(event.clientX, event.clientY);
      if (key) onSelect(key);
      // Released outside every option: stop sliding (unblocks scroll), keep the picker open.
      else setSliding(false);
    };
    const block = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('touchmove', block, { passive: false });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('touchmove', block);
    };
  }, [sliding, signInMessage, choose, onSelect, options]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    const move = (index: number) => {
      event.preventDefault();
      setActive(index);
      requestAnimationFrame(() =>
        ref.current
          ?.querySelector<HTMLButtonElement>(`[data-index="${index}"]`)
          ?.focus()
      );
    };
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        return move(active >= last ? 0 : active + 1);
      case 'ArrowLeft':
      case 'ArrowUp':
        return move(active <= 0 ? last : active - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Escape':
        event.preventDefault();
        return onClose();
      case 'Tab':
        // Close without preventing the default: the provider has already refocused the opener,
        // so Tab continues from it to the next element instead of trapping the keyboard user.
        return onClose();
      default:
    }
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[70]"
        onPointerDown={onClose}
        aria-hidden="true"
      />
      <div
        ref={ref}
        role={signInMessage ? 'dialog' : 'menu'}
        aria-label={title}
        onKeyDown={onKeyDown}
        className="fixed z-[71] flex touch-none select-none items-center gap-0.5 rounded-full border border-line bg-background p-1 shadow-lg"
        style={{
          left: position?.left ?? 0,
          top: position?.top ?? 0,
          visibility: position ? 'visible' : 'hidden',
          maxWidth: `calc(100vw - ${PICKER_MARGIN_PX * 2}px)`,
          WebkitTouchCallout: 'none',
        }}
        onContextMenu={event => event.preventDefault()}
      >
        {signInMessage ? (
          <div className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span>{signInMessage.text}</span>
            <Link
              to="/auth/signin"
              className="font-semibold text-signal underline"
              onClick={onClose}
            >
              {signInMessage.action}
            </Link>
          </div>
        ) : (
          options.map((key, index) => (
            <button
              key={key}
              type="button"
              role="menuitemradio"
              aria-checked={current === key}
              aria-label={labelFor(key)}
              title={labelFor(key)}
              data-reaction-option={key}
              data-index={index}
              data-active={active === index}
              tabIndex={active === index ? 0 : -1}
              onClick={() => onSelect(key)}
              className={`flex size-9 min-w-0 flex-1 items-center justify-center rounded-full transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active === index ? 'scale-125 bg-surface' : ''
              } ${current === key ? 'ring-2 ring-signal' : ''}`}
            >
              <img
                src={REACTION_IMAGES[key]}
                alt=""
                width={26}
                height={26}
                draggable={false}
              />
            </button>
          ))
        )}
      </div>
    </>,
    document.body
  );
}
