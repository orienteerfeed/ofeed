import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { EventPage } from '../../../pages';

export const Route = createFileRoute('/events/$eventId/')({
  component: RouteComponent,
  validateSearch: z.object({
    tab: z.string().default('info'),
    class: z.string().optional(),
    view: z.literal('favorites').optional().catch(undefined),
    splitView: z.literal('cross-class').optional().catch(undefined),
  }),
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  const { tab, view } = Route.useSearch();

  return (
    <EventPage
      eventId={eventId}
      tab={tab}
      showFavorites={view === 'favorites'}
    />
  );
}
