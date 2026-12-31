import { createFileRoute, notFound } from '@tanstack/react-router';
import { RaceReportPage } from '@/pages/Event/RaceReport/RaceReportPage';

export const Route = createFileRoute(
  '/events/$eventId/performance-report/$competitorId'
)({
  beforeLoad: ({ params }) => {
    if (!/^[1-9]\d{0,9}$/.test(params.competitorId)) throw notFound();
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { eventId, competitorId } = Route.useParams();
  return (
    <RaceReportPage eventId={eventId} competitorId={Number(competitorId)} />
  );
}
