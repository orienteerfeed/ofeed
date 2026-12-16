import { createFileRoute } from '@tanstack/react-router';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventOfficePage } from '../../../pages/Event/Office/EventOfficePage';

export const Route = createFileRoute('/events/$eventId/manage/office')({
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  return <EventOfficePage key={eventId} />;
}
