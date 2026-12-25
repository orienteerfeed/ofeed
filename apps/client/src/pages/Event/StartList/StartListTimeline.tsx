import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

import type { StartListRevision } from './start-list.gql';
import { buildTimeline, clock } from './start-list.utils';

export interface StartListTimelineProps {
  revision: StartListRevision;
  timezone: string;
  selectedClass: number | null;
  onSelectClass: (classId: number) => void;
}

/**
 * Starts of every class by corridor. A picture of the whole start; the table
 * below holds the same data for the keyboard and screen readers.
 */
export function StartListTimeline({
  revision,
  timezone,
  selectedClass,
  onSelectClass,
}: StartListTimelineProps) {
  const { t } = useTranslation();
  const timeline = useMemo(() => buildTimeline(revision), [revision]);
  if (!timeline) return null;
  const { from, to } = timeline;
  // With several starts the corridor heading names its start.
  const startNames = new Map(
    revision.startDefinitions.map(item => [item.id, item.name])
  );
  const startLabel = (corridorId: string) => {
    if (revision.startDefinitions.length < 2) return null;
    const id = revision.corridors.find(
      item => item.id === corridorId
    )?.startLocationId;
    return t('Pages.StartList.Overview.Intervals.Start', {
      name:
        (id ? startNames.get(id) : '') ||
        t('Pages.StartList.Overview.Intervals.Unnamed'),
    });
  };
  const left = (at: number) => `${((at - from) / (to - from)) * 100}%`;
  // Keeps one start per minute recognizable; longer events scroll sideways.
  const minWidth = Math.max(480, ((to - from) / 60_000) * 4);
  return (
    <section aria-labelledby="start-list-timeline" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="start-list-timeline" className="text-base font-bold text-ink">
          {t('Pages.StartList.Timeline.Title')}
        </h2>
        <p className="flex flex-wrap gap-4 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3 w-1 rounded-sm bg-ink" />
            {t('Pages.StartList.Timeline.Start')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-3 w-1.5 rounded-sm border border-line-strong"
            />
            {t('Pages.StartList.Timeline.Vacant')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-4 w-1 rounded-sm bg-error" />
            {t('Pages.StartList.Timeline.Problem')}
          </span>
        </p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-line p-3">
        <div className="pr-5" style={{ minWidth: minWidth + 132 }}>
          <div aria-hidden="true" className="relative ml-28 h-5">
            {timeline.ticks.map(tick => (
              <span
                key={tick}
                className="absolute -translate-x-1/2 text-[11px] text-ink-muted tabular-nums"
                style={{ left: left(tick) }}
              >
                {clock(tick, timezone).slice(0, 5)}
              </span>
            ))}
          </div>
          {timeline.corridors.map(corridor => (
            <div key={corridor.id} className="border-t border-line py-2">
              <h3 className="mb-1 text-xs font-semibold text-ink-muted">
                {[
                  startLabel(corridor.id),
                  t('Pages.StartList.Corridor', { name: corridor.name }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </h3>
              {corridor.lanes.length === 0 && (
                <p className="text-xs text-ink-muted">
                  {t('Pages.StartList.Timeline.Empty')}
                </p>
              )}
              {corridor.lanes.map(lane => (
                <button
                  key={lane.classId}
                  type="button"
                  aria-pressed={lane.classId === selectedClass}
                  aria-label={t('Pages.StartList.Timeline.Lane', {
                    name: lane.className,
                    starts: lane.starts.length,
                    vacant: lane.vacancies.length,
                    from: clock(lane.from, timezone),
                    to: clock(lane.to, timezone),
                  })}
                  onClick={() => onSelectClass(lane.classId)}
                  className={cn(
                    'flex h-7 w-full items-center rounded-sm text-left hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    lane.classId === selectedClass && 'bg-sunk'
                  )}
                >
                  <span className="w-28 shrink-0 truncate px-2 text-sm font-medium text-ink">
                    {lane.className}
                  </span>
                  <span className="relative h-full flex-1">
                    {timeline.ticks.map(tick => (
                      <span
                        key={tick}
                        className="absolute inset-y-0 w-px bg-line"
                        style={{ left: left(tick) }}
                      />
                    ))}
                    {lane.vacancies.map(at => (
                      <span
                        key={`v${at}`}
                        className="absolute top-2 h-3 w-1.5 -translate-x-1/2 rounded-sm border border-line-strong bg-background"
                        style={{ left: left(at) }}
                      />
                    ))}
                    {lane.starts.map((start, index) => (
                      <span
                        key={`${start.at}-${index}`}
                        className={cn(
                          'absolute w-[3px] -translate-x-1/2 rounded-sm',
                          start.blocked
                            ? 'top-1 h-5 bg-error'
                            : 'top-2 h-3 bg-ink'
                        )}
                        style={{ left: left(start.at) }}
                      />
                    ))}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
