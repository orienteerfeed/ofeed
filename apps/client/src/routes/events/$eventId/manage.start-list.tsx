import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventStartListPage } from '../../../pages/Event/StartList/EventStartListPage';

export const Route = createFileRoute('/events/$eventId/manage/start-list')({
  validateSearch: z.object({
    revision: z.coerce.number().int().positive().optional().catch(undefined),
  }),
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  const { revision } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <EventStartListPage
      key={eventId}
      eventId={eventId}
      revision={revision}
      onRevisionChange={next =>
        void navigate({ search: { revision: next }, replace: true })
      }
    />
  );
}
