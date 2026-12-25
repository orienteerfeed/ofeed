import { createFileRoute } from '@tanstack/react-router';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventReportsPage } from '../../../pages/Event/Reports/EventReportsPage';
import { reportSearchSchema } from '../../../pages/Event/Reports/report-search';

export const Route = createFileRoute('/events/$eventId/manage/reports')({
  validateSearch: reportSearchSchema,
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <EventReportsPage
      key={eventId}
      eventId={eventId}
      search={search}
      onSearchChange={next => void navigate({ search: next, replace: true })}
    />
  );
}
