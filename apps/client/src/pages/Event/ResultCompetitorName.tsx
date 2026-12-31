import type { HTMLAttributes, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import PATHNAMES from '@/lib/paths/pathnames';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { CompetitorName } from './CompetitorName';
import { useEventFavorites } from './EventFavoritesProvider';
import { FavoriteCompetitorButton } from './FavoriteCompetitorButton';

type ResultCompetitor = {
  id: number | string;
  firstname: string;
  lastname: string;
  organisation?: string | null;
};

/** Link target of the competitor's race report, when rendered inside an event. */
function useRaceReportPath(competitorId: number | string, enabled: boolean) {
  const eventId = useEventFavorites()?.eventId;
  return enabled && eventId
    ? PATHNAMES.eventRaceReport(eventId, Number(competitorId))
    : null;
}

export function RaceReportNameLink({
  competitorId,
  enabled = true,
  children,
}: {
  competitorId: number | string;
  enabled?: boolean;
  children: ReactNode;
}) {
  const report = useRaceReportPath(competitorId, enabled);
  return report ? (
    <Link
      to={report.to}
      params={report.params}
      className="block rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </Link>
  ) : (
    children
  );
}

export function MobileCompetitorActions({
  competitor,
  fullName: showFullName = false,
  raceReport = true,
}: {
  competitor: ResultCompetitor;
  fullName?: boolean;
  /** False where the report is unsupported (relays). */
  raceReport?: boolean;
}) {
  const { t } = useTranslation();
  const report = useRaceReportPath(competitor.id, raceReport);
  const fullName = `${competitor.lastname} ${competitor.firstname}`.trim();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={fullName}
          className="min-h-6 min-w-0 max-w-full rounded-sm text-left underline decoration-muted-foreground/60 decoration-dotted underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
          onClick={event => event.stopPropagation()}
        >
          <CompetitorName competitor={competitor} fullOnMobile={showFullName} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-64 space-y-1 whitespace-normal p-3"
        aria-label={fullName}
      >
        <p className="break-words text-sm font-medium">{fullName}</p>
        {competitor.organisation && (
          <p className="break-words text-sm text-muted-foreground">
            {competitor.organisation}
          </p>
        )}
        {report && (
          <Link
            to={report.to}
            params={report.params}
            className="block py-1 text-sm font-medium underline underline-offset-2"
          >
            {t('Pages.Event.PerformanceReport.Title')}
          </Link>
        )}
        <FavoriteCompetitorButton competitorId={competitor.id} showLabel />
      </PopoverContent>
    </Popover>
  );
}

export function ResultCompetitorName({
  competitor,
  fullNameOnMobile = false,
  trailing,
  containerProps,
  raceReport = true,
}: {
  competitor: ResultCompetitor;
  /** Full name instead of "Lastname F." on mobile (no radio columns). */
  fullNameOnMobile?: boolean;
  /** Rendered inline right after the name (e.g. the reaction summary); must not add height. */
  trailing?: ReactNode;
  /** Extra handlers/attributes for the name line (e.g. hover intent). */
  containerProps?: HTMLAttributes<HTMLDivElement>;
  raceReport?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1" {...containerProps}>
      <MobileCompetitorActions
        competitor={competitor}
        fullName={fullNameOnMobile}
        raceReport={raceReport}
      />
      <FavoriteCompetitorButton
        competitorId={competitor.id}
        className="hidden sm:inline-flex"
      />
      <span className="hidden min-w-0 sm:block">
        <RaceReportNameLink competitorId={competitor.id} enabled={raceReport}>
          <CompetitorName competitor={competitor} />
        </RaceReportNameLink>
      </span>
      {trailing}
    </div>
  );
}
