import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { SmilePlus } from 'lucide-react';
import type { SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { REACTION_IMAGES } from './reactions';
import { useReactions } from './ReactionsProvider';

/**
 * The popup is rendered in a portal but stays a React child of the result row, so its pointer
 * events would bubble into the row's long-press and the name's hover-intent handlers.
 */
const keepInsidePopup = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Minimal inline summary: up to three overlapping emoji plus the total, bold when the viewer
 * reacted. It never adds a line or text of its own. Clicking it opens a read-only popup listing
 * every received reaction with its count (also after the reaction window closed). The results
 * table renders it twice and shows one copy per breakpoint: beside the club name below `lg`,
 * after the competitor name from `lg`.
 *
 * Reacting is a separate path: hovering the name (mouse) or long-pressing the row (touch), plus
 * a screen-reader-only icon button that becomes visible on keyboard focus.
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

  return (
    <span
      data-reaction-summary={competitorId}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 text-xs leading-none text-muted-foreground',
        className
      )}
    >
      {reactions.canReact ? (
        <button
          type="button"
          aria-haspopup="menu"
          aria-label={t('Pages.Event.Results.Reactions.React')}
          data-reaction-opener={competitorId}
          onClick={event =>
            reactions.openFromElement(
              competitorId,
              classId,
              event.currentTarget
            )
          }
          // Invisible and out of the layout until keyboard focus reaches it; never any text.
          className="sr-only rounded-sm focus:outline-none focus-visible:not-sr-only focus-visible:inline-flex focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SmilePlus className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
      {hasReactions ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t('Pages.Event.Results.Reactions.SummaryAria', {
                count: summary.total,
              })}
              data-reaction-total={competitorId}
              className={cn(
                'inline-flex items-center gap-1 rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                summary.highlighted && 'bg-signal-soft'
              )}
            >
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
                className={cn(
                  'tabular-nums',
                  summary.mine && 'font-bold text-ink'
                )}
              >
                {summary.total}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-56 p-3"
            aria-label={t('Pages.Event.Results.Reactions.BreakdownTitle')}
            onPointerDown={keepInsidePopup}
            onPointerMove={keepInsidePopup}
            onPointerUp={keepInsidePopup}
            onContextMenu={keepInsidePopup}
          >
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('Pages.Event.Results.Reactions.BreakdownTitle')}
            </p>
            <ul className="space-y-1.5">
              {summary.breakdown.map(entry => (
                <li
                  key={entry.reaction}
                  data-reaction-breakdown={entry.reaction}
                  className={cn(
                    'flex items-center gap-2 text-sm',
                    summary.mine === entry.reaction && 'font-semibold'
                  )}
                >
                  <img
                    src={REACTION_IMAGES[entry.reaction]}
                    alt=""
                    width={20}
                    height={20}
                    draggable={false}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {t(`Pages.Event.Results.Reactions.Names.${entry.reaction}`)}
                  </span>
                  <span className="tabular-nums">{entry.count}</span>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      ) : null}
    </span>
  );
}
