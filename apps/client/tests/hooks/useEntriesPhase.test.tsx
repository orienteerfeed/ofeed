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

  it('caps very long waits and keeps counting', () => {
    const { result } = renderHook(() =>
      useEntriesPhase('OPEN', at(60 * 24 * HOUR))
    );
    expect(result.current).toBe('OPEN');
    act(() => {
      vi.advanceTimersByTime(2_147_483_647 + 100);
    });
    expect(result.current).toBe('OPEN');
  });

  it('clears the timer on unmount', () => {
    const { unmount } = renderHook(() => useEntriesPhase('OPEN', at(5 * HOUR)));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
