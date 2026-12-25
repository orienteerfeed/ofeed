import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { requireAuth } from '../../../lib/guards';
import { OrganizationDetailPage } from '../../../pages';
import { ORGANIZATION_TABS } from '../../../pages/Organizer/organizer.utils';

export const Route = createFileRoute(
  '/organizer/organizations/$organizationId'
)({
  beforeLoad: async ({ location }) => {
    return await requireAuth({ location });
  },
  validateSearch: z.object({
    tab: z.enum(ORGANIZATION_TABS).optional().catch(undefined),
  }),
  component: RouteComponent,
});

function RouteComponent() {
  const { organizationId } = Route.useParams();
  const { tab } = Route.useSearch();
  return (
    <OrganizationDetailPage
      organizationId={organizationId}
      tab={tab ?? 'details'}
    />
  );
}
