import { createFileRoute } from '@tanstack/react-router';
import { requireAuth } from '../../lib/guards';
import { OrganizerWorkspacePage } from '../../pages';

export const Route = createFileRoute('/organizer/')({
  beforeLoad: async ({ location }) => {
    return await requireAuth({ location });
  },
  component: RouteComponent,
});

function RouteComponent() {
  return <OrganizerWorkspacePage />;
}
