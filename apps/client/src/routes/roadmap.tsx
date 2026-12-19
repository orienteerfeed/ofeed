import { createFileRoute } from '@tanstack/react-router';
import { RoadmapPage } from '../pages';

export const Route = createFileRoute('/roadmap')({
  component: RouteComponent,
});

function RouteComponent() {
  return <RoadmapPage />;
}
