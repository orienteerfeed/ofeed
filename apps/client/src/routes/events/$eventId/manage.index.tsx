import { createFileRoute } from '@tanstack/react-router';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventOverviewPage } from '../../../pages/Event/Overview/EventOverviewPage';

export const Route = createFileRoute('/events/$eventId/manage/')({
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  return <EventOverviewPage key={eventId} eventId={eventId} />;
}
