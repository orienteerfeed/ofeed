import { createFileRoute } from '@tanstack/react-router';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventOverviewPage } from '../../../pages/Event/Overview/EventOverviewPage';

/** `created` marks the first visit right after the creation wizard. */
type OverviewSearch = { created?: true };

export const Route = createFileRoute('/events/$eventId/manage/')({
  validateSearch: (search: Record<string, unknown>): OverviewSearch =>
    search.created === true || search.created === 'true'
      ? { created: true }
      : {},
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  const { created } = Route.useSearch();
  return (
    <EventOverviewPage
      key={eventId}
      eventId={eventId}
      justCreated={created === true}
    />
  );
}
