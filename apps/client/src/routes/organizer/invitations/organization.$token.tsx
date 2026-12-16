import { createFileRoute } from '@tanstack/react-router';
import { requireAuth } from '../../../lib/guards';
import { AcceptInvitationPage } from '../../../pages';

export const Route = createFileRoute(
  '/organizer/invitations/organization/$token'
)({
  beforeLoad: async ({ location }) => {
    return await requireAuth({ location });
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { token } = Route.useParams();
  return <AcceptInvitationPage kind="organization" token={token} />;
}
