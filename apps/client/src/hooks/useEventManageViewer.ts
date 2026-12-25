import { useMemo } from 'react';

import type { EventManageViewer } from '@/lib/event-manage-nav';

import { useAuth } from './useAuth';
import { useEventAccess } from './useEventAccess';

/**
 * Who looks at the event management: the current OWNER member and
 * administrators open every section, the rest of the team what its permissions
 * allow. The historical creator has no access of its own (ADR 0034); the
 * server remains the authority for every operation.
 */
export function useEventManageViewer(eventId: string): EventManageViewer {
  const { isAdmin, isAuthenticated } = useAuth();
  const { can, roles } = useEventAccess(eventId, isAuthenticated);
  const owner = isAuthenticated && (isAdmin() || roles.includes('OWNER'));
  return useMemo(() => ({ owner, can }), [owner, can]);
}
