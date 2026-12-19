import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

import { requireAuth } from '@/lib/guards';
import { ConnectConsentPage } from '@/pages';

const searchSchema = z.object({
  request: z.string().max(128).optional().catch(undefined),
  error: z
    .string()
    .regex(/^[a-z_]{1,64}$/)
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute('/connect/consent')({
  validateSearch: searchSchema,
  beforeLoad: async ({ location, search }) => {
    // An error page needs no account; a consent decision does.
    if (!search.error) await requireAuth({ location });
  },
  component: ConsentRoute,
});

function ConsentRoute() {
  const { request, error } = Route.useSearch();
  return (
    <ConnectConsentPage requestId={request ?? null} error={error ?? null} />
  );
}
