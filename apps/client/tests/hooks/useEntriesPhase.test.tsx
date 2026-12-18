import { useEntriesPhase } from '@/hooks/useEntriesPhase';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const NOW = Date.parse('2026-12-05T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

describe('useEntriesPhase', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts closing soon when the deadline is already inside three hours', () => {
    const { result } = renderHook(() => useEntriesPhase('OPEN', at(2 * HOUR)));
    expect(result.current).toBe('CLOSING_SOON');
  });

  it('does not reschedule on render when the clock advances between reads', () => {
    let calls = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => {
      // Bound the old feedback loop so this regression fails without hanging.
      calls += 1;
      return NOW + Math.min(calls, 10);
    });

    try {
      const { result } = renderHook(() =>
        useEntriesPhase('OPEN', at(4 * HOUR))
      );

      expect(result.current).toBe('OPEN');
      expect(calls).toBeLessThan(10);
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  it('reschedules when the deadline changes and cancels when entries close', () => {
    const { result, rerender } = renderHook(
      (props: { status: 'OPEN' | 'CLOSED'; closeAt: string }) =>
        useEntriesPhase(props.status, props.closeAt),
      { initialProps: { status: 'OPEN', closeAt: at(4 * HOUR) } }
    );

    rerender({ status: 'OPEN', closeAt: at(2 * HOUR) });
    expect(result.current).toBe('CLOSING_SOON');
    expect(vi.getTimerCount()).toBe(1);

    rerender({ status: 'CLOSED', closeAt: at(2 * HOUR) });
    expect(result.current).toBe('CLOSED');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('flips to closing soon without a reload when the window starts', () => {
    const { result } = renderHook(() => useEntriesPhase('OPEN', at(4 * HOUR)));
    expect(result.current).toBe('OPEN');

    act(() => {
      vi.advanceTimersByTime(HOUR - 1000);
    });
    expect(result.current).toBe('OPEN');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(result.current).toBe('CLOSING_SOON');
  });

  it('returns to the server status after the deadline', () => {
    const { result } = renderHook(() => useEntriesPhase('OPEN', at(HOUR)));
    expect(result.current).toBe('CLOSING_SOON');

    act(() => {
      vi.advanceTimersByTime(HOUR + 1000);
    });
    expect(result.current).toBe('OPEN');
  });

  it('does not schedule anything for closed entries or a missing deadline', () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    renderHook(() => useEntriesPhase('CLOSED', at(HOUR)));
    renderHook(() => useEntriesPhase('OPEN', null));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('caps very long waits and keeps counting to the phase change', () => {
    const deadline = 60 * 24 * HOUR;
    const { result } = renderHook(() => useEntriesPhase('OPEN', at(deadline)));
    const elapsed = 2_147_483_647 + 100;

    act(() => {
      vi.advanceTimersByTime(elapsed);
    });
    expect(result.current).toBe('OPEN');
    expect(vi.getTimerCount()).toBe(1);

    act(() => {
      vi.advanceTimersByTime(deadline - 3 * HOUR - elapsed + 50);
    });
    expect(result.current).toBe('CLOSING_SOON');
  });

  it('clears the timer on unmount', () => {
    const { unmount } = renderHook(() => useEntriesPhase('OPEN', at(5 * HOUR)));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
