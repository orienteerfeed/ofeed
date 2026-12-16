import { useMemo } from 'react';

import type { EventManageViewer } from '@/lib/event-manage-nav';

import { useAuth } from './useAuth';
import { useEventAccess } from './useEventAccess';

/**
 * Who looks at the event management: the author and administrators open every
 * section, the rest of the team what its permissions allow.
 */
export function useEventManageViewer(
  eventId: string,
  authorId: number | null | undefined
): EventManageViewer {
  const { user, isAdmin, isAuthenticated } = useAuth();
  const { can } = useEventAccess(eventId, isAuthenticated);
  const owner =
    isAuthenticated && (isAdmin() || (!!user && user.id === authorId));
  return useMemo(() => ({ owner, can }), [owner, can]);
}
