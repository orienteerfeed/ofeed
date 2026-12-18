import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useIsMobile } from '@/hooks/use-mobile';

let listeners: Array<() => void>;
const removeEventListener = vi.fn();
const originalWidth = window.innerWidth;

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
}

beforeEach(() => {
  listeners = [];
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: (_type: string, listener: () => void) => {
          listeners.push(listener);
        },
        removeEventListener,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList
  );
});

afterEach(() => {
  setWidth(originalWidth);
  vi.restoreAllMocks();
});

describe('useIsMobile', () => {
  it('reports desktop widths as not mobile', () => {
    setWidth(1024);
    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 767px)');
  });

  it('reports narrow widths as mobile and follows media query changes', () => {
    setWidth(500);
    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);

    setWidth(1200);
    act(() => listeners.forEach(listener => listener()));
    expect(result.current).toBe(false);

    unmount();
    expect(removeEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function)
    );
  });
});
