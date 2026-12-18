import { gql } from '@apollo/client';
import { MockedProvider } from '@apollo/client/testing/react';
import { renderHook, waitFor } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useEvent } from '@/hooks/useEvent';
import { useEventAuthUsers } from '@/hooks/useEventAuthUsers';

const GET_EVENT_AUTH_USERS = gql`
  query GetEventAuthUsers($eventId: String!) {
    event(id: $eventId) {
      authorId
    }
  }
`;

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

describe('useEventAuthUsers', () => {
  it('skips the query without an event id', () => {
    const { result } = renderHook(() => useEventAuthUsers(''), {
      wrapper: wrapper([]),
    });
    expect(result.current).toEqual({
      event: undefined,
      loading: false,
      error: undefined,
    });
  });

  it('returns the event author', async () => {
    const { result } = renderHook(() => useEventAuthUsers('e1'), {
      wrapper: wrapper([
        {
          request: {
            query: GET_EVENT_AUTH_USERS,
            variables: { eventId: 'e1' },
          },
          result: { data: { event: { __typename: 'Event', authorId: 7 } } },
        },
      ]),
    });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.event).toEqual({ __typename: 'Event', authorId: 7 });
    expect(result.current.error).toBeUndefined();
  });

  it('wraps query errors in a plain Error', async () => {
    const { result } = renderHook(() => useEventAuthUsers('e2'), {
      wrapper: wrapper([
        {
          request: {
            query: GET_EVENT_AUTH_USERS,
            variables: { eventId: 'e2' },
          },
          error: new Error('boom'),
        },
      ]),
    });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.error?.message).toContain('boom');
  });
});
