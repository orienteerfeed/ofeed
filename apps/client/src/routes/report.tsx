import { FEEDBACK_TYPES, type FeedbackType } from '@repo/shared';
import { createFileRoute } from '@tanstack/react-router';
import { ReportPage } from '../pages';

export interface ReportSearch {
  /** Route path the visitor came from; attached to the report. */
  from?: string | undefined;
  type?: FeedbackType | undefined;
}

export const Route = createFileRoute('/report')({
  validateSearch: (search: Record<string, unknown>): ReportSearch => {
    const from =
      typeof search.from === 'string' &&
      search.from.startsWith('/') &&
      !search.from.startsWith('//')
        ? search.from
        : undefined;
    const type = FEEDBACK_TYPES.find(candidate => candidate === search.type);
    return { from, type };
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { from, type } = Route.useSearch();
  return <ReportPage from={from} type={type} />;
}
