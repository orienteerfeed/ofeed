import {
  FEEDBACK_TYPES,
  feedbackScreenSchema,
  type FeedbackScreen,
  type FeedbackType,
} from '@repo/shared';
import { createFileRoute } from '@tanstack/react-router';
import { ReportPage } from '../pages';

export interface ReportSearch {
  /** Optional allowlisted screen label, never a URL. */
  from?: FeedbackScreen | undefined;
  type?: FeedbackType | undefined;
}

export const Route = createFileRoute('/report')({
  validateSearch: (search: Record<string, unknown>): ReportSearch => {
    const from = feedbackScreenSchema.safeParse(search.from).data;
    const type = FEEDBACK_TYPES.find(candidate => candidate === search.type);
    return { from, type };
  },
  component: RouteComponent,
});

function RouteComponent() {
  const { from, type } = Route.useSearch();
  return <ReportPage from={from} type={type} />;
}
