import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useLongPress } from '@/hooks/useLongPress';

const down = (
  over: Partial<{
    pointerType: string;
    isPrimary: boolean;
    x: number;
    y: number;
  }> = {}
) =>
  ({
    pointerType: over.pointerType ?? 'touch',
    isPrimary: over.isPrimary ?? true,
    pointerId: 1,
    clientX: over.x ?? 100,
    clientY: over.y ?? 200,
  }) as never;
const move = (x: number, y: number) => ({ clientX: x, clientY: y }) as never;

describe('useLongPress', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fires after 450 ms with the touch point', () => {
    const { result } = renderHook(() => useLongPress());
    const callback = vi.fn();
    const handlers = result.current.bind(callback);
    handlers.onPointerDown(down());
    act(() => void vi.advanceTimersByTime(449));
    expect(callback).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(callback).toHaveBeenCalledWith({ x: 100, y: 200 }, { pointerId: 1 });
  });

  it('cancels when the finger moves more than 8 px (scrolling)', () => {
    const { result } = renderHook(() => useLongPress());
    const callback = vi.fn();
    const handlers = result.current.bind(callback);
    handlers.onPointerDown(down());
    handlers.onPointerMove(move(100, 209));
    act(() => void vi.advanceTimersByTime(600));
    expect(callback).not.toHaveBeenCalled();
  });

  it('tolerates small jitter within 8 px', () => {
    const { result } = renderHook(() => useLongPress());
    const callback = vi.fn();
    const handlers = result.current.bind(callback);
    handlers.onPointerDown(down());
    handlers.onPointerMove(move(104, 204));
    act(() => void vi.advanceTimersByTime(450));
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('cancels on release and ignores mouse and secondary pointers', () => {
    const { result } = renderHook(() => useLongPress());
    const callback = vi.fn();
    const handlers = result.current.bind(callback);
    handlers.onPointerDown(down());
    handlers.onPointerUp();
    handlers.onPointerDown(down({ pointerType: 'mouse' }));
    handlers.onPointerDown(down({ isPrimary: false }));
    act(() => void vi.advanceTimersByTime(600));
    expect(callback).not.toHaveBeenCalled();
  });

  it('suppresses the native context menu', () => {
    const { result } = renderHook(() => useLongPress());
    const preventDefault = vi.fn();
    result.current.bind(vi.fn()).onContextMenu({ preventDefault } as never);
    expect(preventDefault).toHaveBeenCalled();
  });
});
