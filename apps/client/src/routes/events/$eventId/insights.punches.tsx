import { createFileRoute } from '@tanstack/react-router';
import { EventRadioPunchesPage } from '@/pages/Event/Insights/EventRadioPunchesPage';

export const Route = createFileRoute('/events/$eventId/insights/punches')({
  component: RadioPunchesRoute,
});

function RadioPunchesRoute() {
  const { eventId } = Route.useParams();
  return <EventRadioPunchesPage key={eventId} />;
}
