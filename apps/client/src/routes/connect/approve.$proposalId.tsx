import { createFileRoute } from '@tanstack/react-router';

import { requireAuth } from '@/lib/guards';
import { ConnectApprovePage } from '@/pages';

export const Route = createFileRoute('/connect/approve/$proposalId')({
  beforeLoad: async ({ location }) => requireAuth({ location }),
  component: ApproveRoute,
});

function ApproveRoute() {
  const { proposalId } = Route.useParams();
  return <ConnectApprovePage proposalId={proposalId} />;
}
