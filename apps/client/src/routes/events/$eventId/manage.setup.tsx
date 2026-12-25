import { createFileRoute } from '@tanstack/react-router';
import { requireEventStaffAccess } from '../../../lib/guards';
import { EventSetupGuide } from '../../../pages/Event/Setup/EventSetupGuide';
import {
  isStepId,
  type SetupStepId,
} from '../../../pages/Event/Setup/event-setup-steps';

type SetupSearch = { step?: SetupStepId };

export const Route = createFileRoute('/events/$eventId/manage/setup')({
  validateSearch: (search: Record<string, unknown>): SetupSearch =>
    isStepId(search.step) ? { step: search.step } : {},
  beforeLoad: async ({ location, params }) => {
    return await requireEventStaffAccess({ location, params });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId } = Route.useParams();
  const { step } = Route.useSearch();
  return (
    <EventSetupGuide key={eventId} eventId={eventId} step={step ?? null} />
  );
}
