import { MockedProvider } from '@apollo/client/testing/react';
import { renderHook } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useEvent } from '@/hooks/useEvent';

type Mock = NonNullable<ComponentProps<typeof MockedProvider>['mocks']>;

const wrapper =
  (mocks: Mock) =>
  ({ children }: { children: ReactNode }) => (
    <MockedProvider mocks={mocks}>{children}</MockedProvider>
  );

describe('useEvent', () => {
  it('skips the query without an event id', () => {
    const { result } = renderHook(() => useEvent(''), { wrapper: wrapper([]) });
    expect(result.current.loading).toBe(false);
    expect(result.current.event).toBeUndefined();
    expect(result.current.error).toBeUndefined();
    expect(typeof result.current.refetch).toBe('function');
  });
});
