import type { HTMLAttributes, ReactNode } from 'react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { CompetitorName } from './CompetitorName';
import { FavoriteCompetitorButton } from './FavoriteCompetitorButton';

type ResultCompetitor = {
  id: number | string;
  firstname: string;
  lastname: string;
  organisation?: string | null;
};

export function MobileCompetitorActions({
  competitor,
  fullName: showFullName = false,
}: {
  competitor: ResultCompetitor;
  fullName?: boolean;
}) {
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
}: {
  competitor: ResultCompetitor;
  /** Full name instead of "Lastname F." on mobile (no radio columns). */
  fullNameOnMobile?: boolean;
  /** Rendered inline right after the name (e.g. the reaction summary); must not add height. */
  trailing?: ReactNode;
  /** Extra handlers/attributes for the name line (e.g. hover intent). */
  containerProps?: HTMLAttributes<HTMLDivElement>;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1" {...containerProps}>
      <MobileCompetitorActions
        competitor={competitor}
        fullName={fullNameOnMobile}
      />
      <FavoriteCompetitorButton
        competitorId={competitor.id}
        className="hidden sm:inline-flex"
      />
      <span className="hidden min-w-0 sm:block">
        <CompetitorName competitor={competitor} />
      </span>
      {trailing}
    </div>
  );
}
