import { useQuery } from '@apollo/client/react';
import { useMemo } from 'react';
import {
  MY_EVENT_ACCESS,
  type EventUiPermission,
  type MyEventAccessData,
} from '@/lib/event-access';

export interface EventAccessState {
  loading: boolean;
  /** Set when the access summary could not be loaded (e.g. 404 for non-members). */
  error: Error | null;
  roles: readonly string[];
  organizationId: string | null;
  can: (permission: EventUiPermission) => boolean;
}

/**
 * Loads `myEventAccess(eventId)` for permission-aware UI. Missing or failed
 * access data means "no permissions": actions stay hidden, the server remains
 * the authority.
 */
export function useEventAccess(
  eventId: string,
  enabled = true
): EventAccessState {
  const { data, loading, error } = useQuery<MyEventAccessData>(
    MY_EVENT_ACCESS,
    {
      variables: { eventId },
      fetchPolicy: 'cache-and-network',
      skip: !enabled,
    }
  );
  const summary = data?.myEventAccess;
  return useMemo(() => {
    const permissions = new Set(summary?.permissions ?? []);
    return {
      loading: loading && !summary,
      error: error ?? null,
      roles: summary?.roles ?? [],
      organizationId: summary?.organizationId ?? null,
      can: (permission: EventUiPermission) => permissions.has(permission),
    };
  }, [summary, loading, error]);
}
