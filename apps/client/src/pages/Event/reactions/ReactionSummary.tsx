import { cn } from '@/lib/utils';
import { SmilePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { REACTION_IMAGES } from './reactions';
import { useReactions } from './ReactionsProvider';

/**
 * Minimal inline summary: up to three overlapping emoji plus the total, bold when the viewer
 * reacted. It never adds a line or text of its own. The results table renders it twice and shows
 * one copy per breakpoint: beside the club name below `lg`, after the competitor name from `lg`.
 * Rows without reactions render nothing visible; a keyboard-only button (icon, no text) keeps the
 * picker reachable without a pointer. Mouse users open the picker by hovering the name.
 */
export function ReactionSummary({
  competitorId,
  classId,
  className,
}: {
  competitorId: number;
  classId: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const reactions = useReactions();
  if (!reactions.enabled) return null;
  const summary = reactions.summaryFor(competitorId);
  const hasReactions = summary.total > 0;
  // After the reaction window closed the counts stay visible but cannot be changed.
  if (!reactions.canReact && !hasReactions) return null;
  const label = hasReactions
    ? t('Pages.Event.Results.Reactions.SummaryAria', { count: summary.total })
    : t('Pages.Event.Results.Reactions.React');

  const baseClass =
    'inline-flex shrink-0 items-center gap-1 rounded-sm text-xs leading-none text-muted-foreground';

  const content = hasReactions ? (
    <>
      <span className="flex items-center" aria-hidden="true">
        {summary.top.map((key, index) => (
          <img
            key={key}
            src={REACTION_IMAGES[key]}
            alt=""
            width={14}
            height={14}
            draggable={false}
            className={index > 0 ? '-ml-[3px]' : undefined}
          />
        ))}
      </span>
      <span
        className={cn('tabular-nums', summary.mine && 'font-bold text-ink')}
      >
        {summary.total}
      </span>
    </>
  ) : (
    <SmilePlus className="size-3.5" aria-hidden="true" />
  );

  if (!reactions.canReact) {
    return (
      <span
        role="img"
        aria-label={label}
        data-reaction-summary={competitorId}
        className={cn(
          baseClass,
          summary.highlighted && 'bg-signal-soft',
          className
        )}
      >
        {content}
      </span>
    );
  }

  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-label={label}
      data-reaction-summary={competitorId}
      onClick={event =>
        reactions.openFromElement(competitorId, classId, event.currentTarget)
      }
      className={cn(
        baseClass,
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        // No reactions yet: invisible and out of the layout until keyboard focus reaches it.
        !hasReactions && 'sr-only focus-visible:not-sr-only',
        summary.highlighted && 'bg-signal-soft',
        className
      )}
    >
      {content}
    </button>
  );
}
