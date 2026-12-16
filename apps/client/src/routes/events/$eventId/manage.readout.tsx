import { createFileRoute } from '@tanstack/react-router';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventReadoutPage } from '../../../pages/Event/Readout/EventReadoutPage';

export const Route = createFileRoute('/events/$eventId/manage/readout')({
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  return <EventReadoutPage key={eventId} />;
}
