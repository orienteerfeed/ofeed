import { act, renderHook } from '@testing-library/react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOVER_INTENT_DELAY_MS, useHoverIntent } from '@/hooks/useHoverIntent';

const pointer = (
  x: number,
  y: number,
  pointerType: string = 'mouse'
): ReactPointerEvent<HTMLElement> =>
  ({
    clientX: x,
    clientY: y,
    pointerType,
    currentTarget: document.body,
  }) as unknown as ReactPointerEvent<HTMLElement>;

describe('useHoverIntent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fires with the resting point after the dwell delay', () => {
    const onIntent = vi.fn();
    const { result } = renderHook(() => useHoverIntent());
    const handlers = result.current.bind(onIntent);

    handlers.onPointerEnter(pointer(100, 50));
    act(() => void vi.advanceTimersByTime(HOVER_INTENT_DELAY_MS - 1));
    expect(onIntent).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onIntent).toHaveBeenCalledWith(document.body, { x: 100, y: 50 });
  });

  it('does not fire when the pointer leaves before the delay', () => {
    const onIntent = vi.fn();
    const { result } = renderHook(() => useHoverIntent());
    const handlers = result.current.bind(onIntent);

    handlers.onPointerEnter(pointer(0, 0));
    act(() => void vi.advanceTimersByTime(300));
    handlers.onPointerLeave();
    act(() => void vi.advanceTimersByTime(1000));
    expect(onIntent).not.toHaveBeenCalled();
  });

  it('restarts the dwell when the pointer moves more than the tolerance', () => {
    const onIntent = vi.fn();
    const { result } = renderHook(() => useHoverIntent());
    const handlers = result.current.bind(onIntent);

    handlers.onPointerEnter(pointer(0, 0));
    act(() => void vi.advanceTimersByTime(400));
    handlers.onPointerMove(pointer(5, 0)); // within tolerance: keeps the timer
    act(() => void vi.advanceTimersByTime(200));
    expect(onIntent).toHaveBeenCalledTimes(1);

    const second = vi.fn();
    const next = result.current.bind(second);
    next.onPointerEnter(pointer(0, 0));
    act(() => void vi.advanceTimersByTime(400));
    next.onPointerMove(pointer(40, 0)); // moved away: dwell restarts here
    act(() => void vi.advanceTimersByTime(400));
    expect(second).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(200));
    expect(second).toHaveBeenCalledWith(document.body, { x: 40, y: 0 });
  });

  it('fires once per hover, even if the pointer keeps moving afterwards', () => {
    const onIntent = vi.fn();
    const { result } = renderHook(() => useHoverIntent());
    const handlers = result.current.bind(onIntent);

    handlers.onPointerEnter(pointer(0, 0));
    act(() => void vi.advanceTimersByTime(HOVER_INTENT_DELAY_MS));
    handlers.onPointerMove(pointer(80, 80));
    act(() => void vi.advanceTimersByTime(HOVER_INTENT_DELAY_MS * 2));
    expect(onIntent).toHaveBeenCalledTimes(1);
  });

  it.each(['touch', 'pen'])('ignores %s input', type => {
    const onIntent = vi.fn();
    const { result } = renderHook(() => useHoverIntent());
    const handlers = result.current.bind(onIntent);

    handlers.onPointerEnter(pointer(0, 0, type));
    act(() => void vi.advanceTimersByTime(HOVER_INTENT_DELAY_MS * 2));
    expect(onIntent).not.toHaveBeenCalled();
  });

  it('cancels a pending dwell on unmount', () => {
    const onIntent = vi.fn();
    const { result, unmount } = renderHook(() => useHoverIntent());
    result.current.bind(onIntent).onPointerEnter(pointer(0, 0));
    unmount();
    vi.advanceTimersByTime(HOVER_INTENT_DELAY_MS * 2);
    expect(onIntent).not.toHaveBeenCalled();
  });
});
