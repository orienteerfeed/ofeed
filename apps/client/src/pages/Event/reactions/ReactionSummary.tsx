import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { REACTION_IMAGES } from './reactions';
import { useReactions } from './ReactionsProvider';

/**
 * Inline summary on the club line: up to three overlapping emoji plus the total (bold when the
 * viewer reacted). Rows without reactions only show a hover/focus "React" affordance on desktop.
 * Needs a `group` ancestor (the row) for the hover affordance.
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

  const content = hasReactions ? (
    <>
      {/* -my-0.5: the 16px images must not make the club line taller than its text (row height). */}
      <span className="-my-0.5 flex items-center" aria-hidden="true">
        {summary.top.map((key, index) => (
          <img
            key={key}
            src={REACTION_IMAGES[key]}
            alt=""
            width={16}
            height={16}
            draggable={false}
            className={index ? '-ml-[3px]' : undefined}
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
    <span>{t('Pages.Event.Results.Reactions.React')}</span>
  );
  const baseClass =
    'inline-flex shrink-0 items-center gap-1 rounded-sm text-xs text-muted-foreground';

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
        !hasReactions &&
          'hidden opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:inline-flex',
        summary.highlighted && 'bg-signal-soft',
        className
      )}
    >
      {content}
    </button>
  );
}
