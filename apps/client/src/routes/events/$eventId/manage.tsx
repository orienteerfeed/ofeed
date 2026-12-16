import { createFileRoute, Outlet } from '@tanstack/react-router';

import { requireEventStaffAccess } from '../../../lib/guards';

/**
 * Private zone of one event for its team: every management page lives under
 * `/events/$eventId/manage`. The team check runs once here; a page may add a
 * stricter guard of its own.
 */
export const Route = createFileRoute('/events/$eventId/manage')({
  beforeLoad: async ({ location, params }) =>
    await requireEventStaffAccess({ location, params }),
  component: Outlet,
});
