import { createFileRoute } from '@tanstack/react-router';
import { EventSettingsPage } from '../../../pages';
import { requireEventStaffAccess } from '../../../lib/guards';

export const Route = createFileRoute('/events/$eventId/manage/settings')({
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  return <EventSettingsPage />;
}
