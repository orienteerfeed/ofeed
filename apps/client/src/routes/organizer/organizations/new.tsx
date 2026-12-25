import { createFileRoute } from '@tanstack/react-router';
import { requireAuth } from '../../../lib/guards';
import { CreateOrganizationPage } from '../../../pages';

export const Route = createFileRoute('/organizer/organizations/new')({
  beforeLoad: async ({ location }) => {
    return await requireAuth({ location });
  },
  component: RouteComponent,
});

function RouteComponent() {
  return <CreateOrganizationPage />;
}
