import { createFileRoute } from '@tanstack/react-router';

import { requireAdminOrForbidden } from '@/lib/guards';
import { AdminMcpPage } from '@/pages';

export const Route = createFileRoute('/admin/mcp')({
  beforeLoad: async () => requireAdminOrForbidden(),
  component: AdminMcpRoute,
});

function AdminMcpRoute() {
  return <AdminMcpPage />;
}
