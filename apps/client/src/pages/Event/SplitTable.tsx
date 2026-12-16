import { Alert } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatSecondsToTime } from '@/lib/date';
import { cn } from '@/lib/utils';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { CompetitorName } from './CompetitorName';
import { useEventFavorites } from './EventFavoritesProvider';
import { FavoriteCompetitorButton } from './FavoriteCompetitorButton';
import { MobileCompetitorActions } from './ResultCompetitorName';
import { ResultsViewport } from './ResultsViewport';
import {
  compareWithFavorites,
  formatTimeDiff,
  getFinalLegTime,
  getLeadOverNext,
  getMeasureTime,
  type ComparableRunner,
  type FavoriteComparison,
  type SplitMeasure,
} from './split-comparison.utils';
import {
  getResultStatusDisplay,
  getResultStatusPriority,
} from './result-list.utils';
import {
  computeLoss,
  rankByTime,
  type TimedEntry,
} from './result-ranking.utils';
import {
  filterValidSplitResultCompetitors,
  getLegTime,
  isVisibleSplitResultCompetitor,
} from './split-results.utils';

const mobileResultsTableClassName =
  'overflow-x-auto [&_table]:text-sm [&_th]:px-1.5 sm:[&_th]:px-2 [&_td]:px-1.5 sm:[&_td]:px-2';

const headCellClassName =
  'h-9 px-2 text-xs font-medium text-ink-muted whitespace-nowrap';

// Types
interface Split {
  controlCode: string;
  time: number;
}

interface Competitor {
  id: string;
  firstname: string;
  lastname: string;
  organisation: string;
  finishTime?: string;
  time?: number;
  status: string;
  splits: Split[];
  bibNumber?: string;
  startTime?: string;
}

interface ProcessedCompetitor extends Competitor {
  position?: number | string | undefined;
  positionTooltip?: string | undefined;
  loss?: number | undefined;
}

interface SplitTableProps {
  competitors: Competitor[];
  isLoading?: boolean;
  error?: unknown;
  courseControlCodes?: string[] | undefined;
}

interface LegPositionData {
  [splitIndex: number]: {
    [competitorId: string]: number;
  };
}

interface SplitPositionData {
  [splitIndex: number]: {
    [competitorId: string]: number;
  };
}

type BestLegTimes = Array<number | null>;
type LegLossData = Array<{ [competitorId: string]: number }>;

// Sorting types
type SortField =
  | 'position'
  | 'time'
  | 'loss'
  | `leg-${number}`
  | `split-${number}`
  | 'final-leg';
type SortDirection = 'asc' | 'desc';

interface SortConfig {
  field: SortField;
  direction: SortDirection;
}

// Thresholds for highlighting - based on standard deviation from competitor's average loss
const TIME_LOSS_DEVIATION_THRESHOLDS = {
  SIGNIFICANT_LOSS: 1.5, // 1.5x standard deviation
  MAJOR_LOSS: 2.5, // 2.5x standard deviation
  CRITICAL_LOSS: 4.0, // 4.0x standard deviation
};

// Helper functions
const calculatePositions = (runners: Competitor[]): ProcessedCompetitor[] => {
  const clonedRunners: ProcessedCompetitor[] = runners.map(runner => ({
    ...runner,
  }));

  const finishedRunners = filterValidSplitResultCompetitors(clonedRunners);
  const { rankById, bestTime } = rankByTime(
    finishedRunners.map(r => ({ id: r.id, time: r.time ?? 0 }))
  );

  return clonedRunners.map(runner => {
    const finished = finishedRunners.find(r => r.id === runner.id);

    if (finished) {
      return {
        ...runner,
        position: rankById.get(finished.id),
        loss: computeLoss(finished.time, bestTime),
      };
    }

    const statusDisplay = getResultStatusDisplay(runner.status);
    return {
      ...runner,
      position: statusDisplay.emoji,
      positionTooltip: statusDisplay.tooltip,
      loss: undefined,
    };
  });
};

const calculateSplitPositions = (
  competitors: ProcessedCompetitor[],
  controlCodes: string[]
): SplitPositionData => {
  const positions: SplitPositionData = {};

  controlCodes.forEach((_, index) => {
    const runnersWithSplit: TimedEntry[] = competitors
      .map(c => {
        const split = c.splits[index];
        return split && typeof split.time === 'number'
          ? { id: c.id, time: split.time }
          : null;
      })
      .filter((entry): entry is TimedEntry => entry !== null);

    positions[index] = Object.fromEntries(
      rankByTime(runnersWithSplit).rankById
    );
  });

  return positions;
};

// Calculate average and standard deviation of losses for each competitor
const calculateCompetitorLossStats = (
  competitors: Competitor[],
  legLosses: LegLossData
): {
  [competitorId: string]: {
    averageLoss: number;
    standardDeviation: number;
    losses: number[];
  };
} => {
  const stats: {
    [competitorId: string]: {
      averageLoss: number;
      standardDeviation: number;
      losses: number[];
    };
  } = {};

  competitors.forEach(competitor => {
    const losses: number[] = [];

    legLosses.forEach(lossesAtSplit => {
      const legLoss = lossesAtSplit?.[competitor.id];
      if (legLoss !== undefined && legLoss > 0) {
        losses.push(legLoss);
      }
    });

    if (losses.length > 0) {
      const averageLoss =
        losses.reduce((sum, loss) => sum + loss, 0) / losses.length;
      const variance =
        losses.reduce((sum, loss) => sum + Math.pow(loss - averageLoss, 2), 0) /
        losses.length;
      const standardDeviation = Math.sqrt(variance);

      stats[competitor.id] = {
        averageLoss,
        standardDeviation,
        losses,
      };
    } else {
      stats[competitor.id] = {
        averageLoss: 0,
        standardDeviation: 0,
        losses: [],
      };
    }
  });

  return stats;
};

const getLossDeviationLevel = (
  loss: number,
  averageLoss: number,
  standardDeviation: number
): 'none' | 'significant' | 'major' | 'critical' => {
  if (standardDeviation === 0) return 'none'; // No variation to measure against

  const deviation = (loss - averageLoss) / standardDeviation;

  if (deviation >= TIME_LOSS_DEVIATION_THRESHOLDS.CRITICAL_LOSS)
    return 'critical';
  if (deviation >= TIME_LOSS_DEVIATION_THRESHOLDS.MAJOR_LOSS) return 'major';
  if (deviation >= TIME_LOSS_DEVIATION_THRESHOLDS.SIGNIFICANT_LOSS)
    return 'significant';
  return 'none';
};

/** Text-only highlight, like the results table; critical also gets a tint. */
const getLossColorClass = (lossLevel: string): string => {
  switch (lossLevel) {
    case 'significant':
      return 'font-medium text-warning';
    case 'major':
      return 'font-semibold text-error';
    case 'critical':
      return 'rounded-sm bg-error/10 px-1 font-bold text-error';
    default:
      return 'font-medium text-ink';
  }
};

/** Deviation line for a leg flagged as significantly slower than usual. */
const getDeviationTooltip = (
  t: TFunction,
  loss: number,
  averageLoss: number,
  standardDeviation: number,
  lossLevel: 'significant' | 'major' | 'critical'
): string => {
  const params = {
    time: formatSecondsToTime(loss),
    deviation: ((loss - averageLoss) / standardDeviation).toFixed(1),
  };
  switch (lossLevel) {
    case 'critical':
      return t('Pages.Event.Splits.TooltipCriticalDeviation', params);
    case 'major':
      return t('Pages.Event.Splits.TooltipMajorDeviation', params);
    default:
      return t('Pages.Event.Splits.TooltipSignificantDeviation', params);
  }
};

interface SplitTimeTooltipProps {
  title: string;
  /** Fastest leg or leader at this control. */
  isBest: boolean;
  bestLabel: string;
  /** This runner's time minus the best time. */
  diffToBest: number | null;
  /** Gap from the best to the second best time. */
  leadOverNext: number | null;
  /** Kind of reference: fastest time for legs, leader for cumulative. */
  reference: 'fastest' | 'leader';
  deviation?: string | undefined;
  favorites: FavoriteComparison[];
}

/**
 * One tooltip layout for leg, cumulative and finish-leg times: what the time
 * is, the gap to the fastest / leader (or the lead over the next runner),
 * an optional deviation note, and the loss or lead against the viewer's
 * favourites who ran the same controls.
 */
const SplitTimeTooltip: React.FC<SplitTimeTooltipProps> = ({
  title,
  isBest,
  bestLabel,
  diffToBest,
  leadOverNext,
  reference,
  deviation,
  favorites,
}) => {
  const { t } = useTranslation();
  return (
    <TooltipContent className="max-w-[300px] space-y-1 text-xs">
      <p className="font-medium">{title}</p>
      {isBest ? (
        <p>
          <span className="font-semibold">{bestLabel}</span>
          {leadOverNext !== null && leadOverNext > 0 && (
            <>
              {' '}
              {t('Pages.Event.Splits.TooltipAheadOfNext', {
                time: formatSecondsToTime(leadOverNext),
              })}
            </>
          )}
        </p>
      ) : (
        diffToBest !== null &&
        diffToBest >= 0 && (
          <p data-tooltip-diff>
            {t(
              reference === 'fastest'
                ? 'Pages.Event.Splits.TooltipLossToBest'
                : 'Pages.Event.Splits.TooltipLossToLeader',
              { time: formatSecondsToTime(diffToBest) }
            )}
          </p>
        )
      )}
      {deviation && <p className="font-semibold">{deviation}</p>}
      {favorites.length > 0 && (
        <div
          data-tooltip-favorites
          className="mt-1 border-t border-current/20 pt-1"
        >
          <p className="opacity-80">
            {t('Pages.Event.Splits.TooltipFavorites')}
          </p>
          <ul>
            {favorites.map(favorite => (
              <li key={favorite.id} className="flex justify-between gap-3">
                <span className="truncate">{favorite.name}</span>
                <span className="font-semibold tabular-nums">
                  {formatTimeDiff(favorite.diff)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </TooltipContent>
  );
};

// Sorting helper functions
const getCompetitorSortValue = (
  competitor: ProcessedCompetitor,
  field: SortField
): number | string => {
  switch (field) {
    case 'position':
      return typeof competitor.position === 'number'
        ? competitor.position
        : 9999;

    case 'time':
      return competitor.time ?? Infinity;

    case 'loss':
      return competitor.loss ?? Infinity;

    case 'final-leg':
      return getFinalLegTime(competitor) ?? Infinity;

    default:
      if (field.startsWith('leg-')) {
        const legIndex = parseInt(field.split('-')[1] ?? '0');
        const legTime = getLegTime(competitor.splits, legIndex);
        return legTime ?? Infinity;
      }

      if (field.startsWith('split-')) {
        const splitIndex = parseInt(field.split('-')[1] ?? '0');
        const splitTime = competitor.splits[splitIndex]?.time;
        return splitTime ?? Infinity;
      }

      return Infinity;
  }
};

const sortCompetitors = (
  competitors: ProcessedCompetitor[],
  sortConfig: SortConfig
): ProcessedCompetitor[] => {
  return [...competitors].sort((a, b) => {
    const aValue = getCompetitorSortValue(a, sortConfig.field);
    const bValue = getCompetitorSortValue(b, sortConfig.field);

    let result = 0;

    if (typeof aValue === 'number' && typeof bValue === 'number') {
      result = aValue - bValue;
    } else {
      result = String(aValue).localeCompare(String(bValue));
    }

    return sortConfig.direction === 'asc' ? result : -result;
  });
};

// Main Component
export const SplitTable: React.FC<SplitTableProps> = ({
  competitors,
  isLoading = false,
  error,
  courseControlCodes,
}) => {
  const { t } = useTranslation();
  const [showClubs, setShowClubs] = useState(false);
  const [sortConfig, setSortConfig] = useState<SortConfig>({
    field: 'position',
    direction: 'asc',
  });

  // Sort competitors by status and time initially
  const sortedCompetitors = useMemo(() => {
    return [...competitors].sort((a, b) => {
      const statusA = getResultStatusPriority(a.status);
      const statusB = getResultStatusPriority(b.status);
      if (statusA !== statusB) return statusA - statusB;
      return (a.time ?? Infinity) - (b.time ?? Infinity);
    });
  }, [competitors]);

  // Preprocess competitors data
  const processedCompetitors = useMemo(() => {
    return calculatePositions(sortedCompetitors);
  }, [sortedCompetitors]);

  const validResultCompetitors = useMemo(
    () => filterValidSplitResultCompetitors(sortedCompetitors),
    [sortedCompetitors]
  );

  const validProcessedCompetitors = useMemo(
    () => filterValidSplitResultCompetitors(processedCompetitors),
    [processedCompetitors]
  );

  // A new leader may have fewer recorded controls. Keep the fullest sequence,
  // including repeated visits, rather than changing columns with the ranking.
  const recordedCodes = competitors.reduce<string[]>(
    (longest, runner) =>
      runner.splits.length > longest.length
        ? runner.splits.map(split => split.controlCode)
        : longest,
    []
  );
  // Use course order only when split indexes describe that same sequence.
  // Radio-only or forked sequences must retain their original split indexes.
  const incomingCodes =
    courseControlCodes?.length &&
    recordedCodes.length > 0 &&
    recordedCodes.every((code, index) => code === courseControlCodes[index])
      ? courseControlCodes
      : recordedCodes;
  const [controlCodes, setControlCodes] = useState(incomingCodes);
  if (incomingCodes.length > controlCodes.length)
    setControlCodes(incomingCodes);

  // Apply sorting
  const sortedAndProcessedCompetitors = useMemo(() => {
    return sortCompetitors(processedCompetitors, sortConfig);
  }, [processedCompetitors, sortConfig]);

  // Calculate best leg times and leg positions
  const { bestLegTimes, legPositions, legLosses } = useMemo(() => {
    const bestLegTimes: BestLegTimes = [];
    const legPositions: LegPositionData = {};
    const legLosses: LegLossData = [];

    controlCodes.forEach((_, idx) => {
      const legResults: TimedEntry[] = [];

      validResultCompetitors.forEach(c => {
        const legTime = getLegTime(c.splits, idx);
        if (legTime !== null && !isNaN(legTime)) {
          legResults.push({ id: c.id, time: legTime });
        }
      });

      const { rankById, bestTime } = rankByTime(legResults);
      bestLegTimes[idx] = bestTime ?? null;
      legPositions[idx] = Object.fromEntries(rankById);

      legLosses[idx] = {};
      if (bestTime != null) {
        legResults.forEach(r => {
          legLosses[idx]![r.id] = r.time - bestTime;
        });
      }
    });

    return { bestLegTimes, legPositions, legLosses };
  }, [controlCodes, validResultCompetitors]);

  // Final leg (last control to finish): rank and loss to the fastest.
  const finalLeg = useMemo(() => {
    const results: TimedEntry[] = [];
    validResultCompetitors.forEach(c => {
      const time = getFinalLegTime(c);
      if (time !== null) results.push({ id: c.id, time });
    });
    const { rankById, bestTime } = rankByTime(results);
    return { rankById, bestTime: bestTime ?? null };
  }, [validResultCompetitors]);

  // Gap from the best to the second best, per leg, per control (cumulative)
  // and for the finish leg; plus the leader's cumulative time per control.
  const leads = useMemo(() => {
    const timesFor = (measure: SplitMeasure) =>
      validResultCompetitors
        .map(c => getMeasureTime(c, measure))
        .filter((time): time is number => time !== null);
    const leg = controlCodes.map((_, index) =>
      getLeadOverNext(timesFor({ kind: 'leg', index }))
    );
    const cumulativeTimes = controlCodes.map((_, index) =>
      timesFor({ kind: 'cumulative', index })
    );
    return {
      leg,
      cumulative: cumulativeTimes.map(getLeadOverNext),
      leaderTimes: cumulativeTimes.map(times =>
        times.length ? Math.min(...times) : null
      ),
      final: getLeadOverNext(timesFor({ kind: 'final' })),
      finish: getLeadOverNext(timesFor({ kind: 'finish' })),
    };
  }, [controlCodes, validResultCompetitors]);

  // The viewer's favourites in this class, compared in tooltips.
  const favoriteIds = useEventFavorites()?.ids;
  const favoriteRunners = useMemo(
    () =>
      favoriteIds && favoriteIds.size > 0
        ? competitors.filter(c => favoriteIds.has(Number(c.id)))
        : [],
    [competitors, favoriteIds]
  );

  // Calculate competitor loss statistics
  const competitorLossStats = useMemo(() => {
    return calculateCompetitorLossStats(validResultCompetitors, legLosses);
  }, [validResultCompetitors, controlCodes, legLosses]);

  const splitPositions = useMemo(() => {
    return calculateSplitPositions(validProcessedCompetitors, controlCodes);
  }, [validProcessedCompetitors, controlCodes]);

  const visibleCompetitors = sortedAndProcessedCompetitors.filter(
    isVisibleSplitResultCompetitor
  );
  // Sort handler
  const handleSort = (field: SortField) => {
    setSortConfig(current => {
      if (current.field === field) {
        // Toggle direction if same field
        return {
          field,
          direction: current.direction === 'asc' ? 'desc' : 'asc',
        };
      }
      // New field, default to ascending
      return {
        field,
        direction: 'asc',
      };
    });
  };

  // Reset to default sorting
  const resetSorting = () => {
    setSortConfig({
      field: 'position',
      direction: 'asc',
    });
  };

  const getSortIcon = (field: SortField) => {
    if (sortConfig.field !== field) {
      return (
        <ArrowUpDown
          className={cn(
            'h-3 w-3 shrink-0 opacity-40',
            field === 'position' && 'max-sm:hidden'
          )}
        />
      );
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3 shrink-0" />
    ) : (
      <ArrowDown className="h-3 w-3 shrink-0" />
    );
  };

  const getSortFieldLabel = (field: SortField) => {
    if (field === 'position') {
      return t('Pages.Event.Splits.SortFieldPosition');
    }

    if (field === 'time') {
      return t('Pages.Event.Splits.SortFieldFinishTime');
    }

    if (field === 'loss') {
      return t('Pages.Event.Splits.SortFieldLossToLeader');
    }

    if (field === 'final-leg') {
      return t('Pages.Event.Splits.SortFieldFinalLegTime');
    }

    if (field.startsWith('leg-')) {
      return t('Pages.Event.Splits.SortFieldLeg', {
        number: parseInt(field.split('-')[1] ?? '0') + 1,
      });
    }

    if (field.startsWith('split-')) {
      return t('Pages.Event.Splits.SortFieldSplit', {
        number: parseInt(field.split('-')[1] ?? '0') + 1,
      });
    }

    return field;
  };

  if (isLoading && competitors.length === 0) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin mr-2" />
          <span>{t('Pages.Event.Splits.LoadingTimes')}</span>
        </CardContent>
      </Card>
    );
  }

  if (error && competitors.length === 0) {
    return (
      <Alert
        severity="error"
        variant="outlined"
        title={t('Pages.Event.Splits.ErrorLoadingTimes')}
      >
        {error instanceof Error ? error.message : String(error)}
      </Alert>
    );
  }

  if (visibleCompetitors.length === 0) {
    return (
      <Alert
        severity="info"
        variant="outlined"
        title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
      >
        {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
          view: t('Pages.Event.Alert.ViewSplits'),
        })}
      </Alert>
    );
  }

  const isDefaultSort =
    sortConfig.field === 'position' && sortConfig.direction === 'asc';

  const getAriaSort = (field: SortField) =>
    sortConfig.field === field
      ? sortConfig.direction === 'asc'
        ? 'ascending'
        : 'descending'
      : undefined;

  const renderSortButton = (
    field: SortField,
    label: React.ReactNode,
    title?: string
  ) => (
    <button
      type="button"
      title={title}
      onClick={() => handleSort(field)}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-sm text-xs font-medium transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        sortConfig.field === field ? 'text-ink' : 'text-ink-muted'
      )}
    >
      <span className="truncate">{label}</span>
      {getSortIcon(field)}
    </button>
  );

  return (
    <TooltipProvider>
      <div
        className={cn(
          'flex flex-wrap items-center justify-end gap-2 pb-2',
          isDefaultSort && 'sm:hidden'
        )}
      >
        {!isDefaultSort && (
          <span className="mr-auto text-xs text-ink-muted">
            {t('Pages.Event.Splits.SortedBy')}{' '}
            <span className="font-medium text-ink">
              {t('Pages.Event.Splits.SortSummary', {
                direction: t(
                  sortConfig.direction === 'asc'
                    ? 'Pages.Event.Splits.SortDirectionAsc'
                    : 'Pages.Event.Splits.SortDirectionDesc'
                ),
                field: getSortFieldLabel(sortConfig.field),
              })}
            </span>
          </span>
        )}
        <Button
          variant="outline"
          size="sm"
          className="h-8 sm:hidden"
          aria-pressed={showClubs}
          onClick={() => setShowClubs(value => !value)}
        >
          {t('Pages.Event.Splits.ShowClubs')}
        </Button>
        {!isDefaultSort && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('Pages.Event.Splits.ResetSort')}
            onClick={resetSorting}
            className="h-8 gap-1 text-ink-muted hover:text-ink"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">
              {t('Pages.Event.Splits.ResetSort')}
            </span>
          </Button>
        )}
      </div>

      <ResultsViewport splits error={error}>
        <div data-result-scroll className={mobileResultsTableClassName}>
          <Table
            data-results-table="splits"
            data-show-clubs={showClubs}
            style={{
              // Fill the container when there are few controls; data columns
              // (no explicit width) share the extra space.
              width: `max(100%, calc(var(--split-rank-width) + var(--split-name-width) + 160px + ${controlCodes.length + 1} * var(--split-data-width)))`,
            }}
          >
            <colgroup>
              <col style={{ width: 'var(--split-rank-width)' }} />
              <col style={{ width: 'var(--split-name-width)' }} />
              <col style={{ width: 80 }} />
              <col style={{ width: 80 }} />
              {controlCodes.map((_, index) => (
                <col key={index} />
              ))}
              <col />
            </colgroup>
            <TableHeader>
              <TableRow className="border-b-0 bg-surface hover:bg-surface">
                <TableHead
                  aria-sort={getAriaSort('position')}
                  className={cn(headCellClassName, 'text-right')}
                >
                  {renderSortButton('position', '#')}
                </TableHead>
                <TableHead className={headCellClassName}>
                  {t('Pages.Event.Splits.Competitor')}
                </TableHead>
                <TableHead
                  aria-sort={getAriaSort('time')}
                  className={cn(headCellClassName, 'text-right')}
                >
                  {renderSortButton('time', t('Pages.Event.Splits.Finish'))}
                </TableHead>
                <TableHead
                  aria-sort={getAriaSort('loss')}
                  className={cn(headCellClassName, 'text-right')}
                >
                  {renderSortButton('loss', t('Pages.Event.Splits.Loss'))}
                </TableHead>
                {controlCodes.map((code, i) => (
                  <TableHead
                    key={i}
                    aria-sort={getAriaSort(`leg-${i}`)}
                    className={cn(headCellClassName, 'text-right')}
                  >
                    {renderSortButton(
                      `leg-${i}`,
                      <span className="tabular-nums">{code}</span>,
                      t('Pages.Event.Splits.SortFieldLeg', { number: i + 1 })
                    )}
                  </TableHead>
                ))}
                <TableHead
                  aria-sort={getAriaSort('final-leg')}
                  className={cn(headCellClassName, 'text-right')}
                >
                  {renderSortButton(
                    'final-leg',
                    t('Pages.Event.Splits.FinalLeg'),
                    t('Pages.Event.Splits.SortFieldFinalLegTime')
                  )}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleCompetitors.map(competitor => (
                <CompetitorRow
                  key={competitor.id}
                  competitor={competitor}
                  controlCodes={controlCodes}
                  bestLegTimes={bestLegTimes}
                  legPositions={legPositions}
                  legLosses={legLosses}
                  competitorLossStats={competitorLossStats}
                  splitPositions={splitPositions}
                  finalLegRank={finalLeg.rankById.get(competitor.id)}
                  bestFinalLegTime={finalLeg.bestTime}
                  leads={leads}
                  favoriteRunners={favoriteRunners}
                  showClubs={showClubs}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      </ResultsViewport>

      {/* Legend */}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 px-2 pt-3 text-xs text-ink-muted">
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-success" />
          {t('Pages.Event.Splits.LegendFastestLegTime')}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-info" />
          {t('Pages.Event.Splits.LegendBestCumulativeTime')}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
          {t('Pages.Event.Splits.LegendSignificantDeviation')}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-error" />
          {t('Pages.Event.Splits.LegendMajorDeviation')}
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2 rounded-full bg-error ring-2 ring-error/25"
          />
          {t('Pages.Event.Splits.LegendCriticalDeviation')}
        </li>
      </ul>
    </TooltipProvider>
  );
};

// Sub-components
interface CompetitorRowProps {
  competitor: ProcessedCompetitor;
  controlCodes: string[];
  bestLegTimes: BestLegTimes;
  legPositions: LegPositionData;
  legLosses: LegLossData;
  competitorLossStats: {
    [competitorId: string]: {
      averageLoss: number;
      standardDeviation: number;
      losses: number[];
    };
  };
  splitPositions: SplitPositionData;
  finalLegRank: number | undefined;
  bestFinalLegTime: number | null;
  leads: {
    leg: Array<number | null>;
    cumulative: Array<number | null>;
    leaderTimes: Array<number | null>;
    final: number | null;
    finish: number | null;
  };
  favoriteRunners: ComparableRunner[];
  showClubs: boolean;
}

const CompetitorRow: React.FC<CompetitorRowProps> = ({
  competitor,
  controlCodes,
  bestLegTimes,
  legPositions,
  legLosses,
  competitorLossStats,
  splitPositions,
  finalLegRank,
  bestFinalLegTime,
  leads,
  favoriteRunners,
  showClubs,
}) => {
  const { t } = useTranslation();
  const competitorStats = competitorLossStats[competitor.id];
  const finalLegTime = getFinalLegTime(competitor);
  const finalLegLoss =
    finalLegTime !== null && bestFinalLegTime !== null
      ? finalLegTime - bestFinalLegTime
      : null;
  const isBestFinalLeg = finalLegRank === 1;
  const compare = (measure: SplitMeasure) =>
    compareWithFavorites(competitor, favoriteRunners, measure);

  return (
    <TableRow
      data-status={competitor.status}
      className={cn(
        'h-11 border-b border-line bg-background transition-colors hover:bg-surface',
        typeof competitor.position !== 'number' && 'text-ink-muted'
      )}
    >
      <TableCell className="px-2 py-1 text-right text-sm font-bold tabular-nums sm:text-base">
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              {competitor.position}
              {typeof competitor.position === 'number' && '.'}
            </span>
          </TooltipTrigger>
          {competitor.positionTooltip && (
            <TooltipContent>
              <p>{competitor.positionTooltip}</p>
            </TooltipContent>
          )}
        </Tooltip>
      </TableCell>

      <TableCell className="px-2 py-1">
        <div className="flex items-center gap-1">
          <FavoriteCompetitorButton
            competitorId={competitor.id}
            className="hidden sm:inline-flex"
          />
          <div className="flex min-w-0 flex-col">
            <MobileCompetitorActions competitor={competitor} />
            <span className="hidden truncate text-sm font-semibold sm:block">
              <CompetitorName competitor={competitor} />
            </span>
            <span
              title={competitor.organisation}
              className={cn(
                showClubs ? 'block' : 'hidden',
                'truncate text-xs text-ink-muted sm:block'
              )}
            >
              {competitor.organisation}
            </span>
          </div>
        </div>
      </TableCell>

      <TableCell className="px-2 py-1 text-right text-sm font-bold tabular-nums">
        {competitor.time ? formatSecondsToTime(competitor.time) : '-'}
      </TableCell>

      <TableCell className="px-2 py-1 text-right text-sm tabular-nums text-ink-muted">
        {competitor.loss && competitor.loss > 0
          ? `+${formatSecondsToTime(competitor.loss)}`
          : '-'}
      </TableCell>

      {/* Leg Times */}
      {controlCodes.map((code, index) => {
        const legTime = getLegTime(competitor.splits, index);
        const legPosition = legPositions[index]?.[competitor.id];
        const splitPosition = splitPositions[index]?.[competitor.id];
        const splitTime = competitor.splits[index]?.time;

        const rawBestTime = bestLegTimes[index];
        const bestTime: number | null = rawBestTime ?? null;

        const isBestLeg =
          legTime !== null && bestTime !== null && legTime === bestTime;
        const isBestSplit = splitPosition === 1;
        const legLoss = legLosses[index]?.[competitor.id];

        const lossLevel =
          legLoss !== undefined &&
          competitorStats &&
          competitorStats.standardDeviation > 0
            ? getLossDeviationLevel(
                legLoss,
                competitorStats.averageLoss,
                competitorStats.standardDeviation
              )
            : 'none';

        const showLossWarning = lossLevel !== 'none' && !isBestLeg;

        return (
          <TableCell
            key={index}
            className="px-2 py-1 text-right tabular-nums leading-tight"
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  data-split-time="leg"
                  data-state={
                    isBestLeg
                      ? 'fastest'
                      : showLossWarning
                        ? `loss-${lossLevel}`
                        : undefined
                  }
                  className="text-sm"
                >
                  <span
                    className={cn(
                      isBestLeg
                        ? 'font-bold text-success'
                        : showLossWarning
                          ? getLossColorClass(lossLevel)
                          : 'font-medium text-ink'
                    )}
                  >
                    {legTime ? formatSecondsToTime(legTime) : '-'}
                  </span>
                  {legPosition && (
                    <span className="ml-1 text-xs font-normal text-ink-muted">
                      ({legPosition})
                    </span>
                  )}
                </div>
              </TooltipTrigger>
              <SplitTimeTooltip
                title={t('Pages.Event.Splits.TooltipLegTimeTo', {
                  controlCode: code,
                })}
                isBest={isBestLeg}
                bestLabel={t('Pages.Event.Splits.TooltipFastestLeg')}
                diffToBest={
                  bestTime !== null && legTime !== null
                    ? legTime - bestTime
                    : null
                }
                leadOverNext={leads.leg[index] ?? null}
                reference="fastest"
                deviation={
                  showLossWarning && competitorStats && legLoss !== undefined
                    ? getDeviationTooltip(
                        t,
                        legLoss,
                        competitorStats.averageLoss,
                        competitorStats.standardDeviation,
                        lossLevel
                      )
                    : undefined
                }
                favorites={compare({ kind: 'leg', index })}
              />
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  data-split-time="cumulative"
                  data-state={isBestSplit ? 'leading' : undefined}
                  className="mt-0.5 text-xs"
                >
                  <span
                    className={
                      isBestSplit ? 'font-semibold text-info' : 'text-ink-muted'
                    }
                  >
                    {splitTime ? formatSecondsToTime(splitTime) : '-'}
                  </span>
                  {splitPosition && (
                    <span className="ml-1 text-ink-muted">
                      ({splitPosition})
                    </span>
                  )}
                </div>
              </TooltipTrigger>
              <SplitTimeTooltip
                title={t('Pages.Event.Splits.TooltipCumulativeTimeAt', {
                  controlCode: code,
                })}
                isBest={isBestSplit}
                bestLabel={t('Pages.Event.Splits.TooltipLeadingAtPoint')}
                diffToBest={
                  splitTime && leads.leaderTimes[index] != null
                    ? splitTime - leads.leaderTimes[index]
                    : null
                }
                leadOverNext={leads.cumulative[index] ?? null}
                reference="leader"
                favorites={compare({ kind: 'cumulative', index })}
              />
            </Tooltip>
          </TableCell>
        );
      })}

      {/* Final Leg */}
      <TableCell className="px-2 py-1 text-right tabular-nums leading-tight">
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              data-split-time="final"
              data-state={isBestFinalLeg ? 'fastest' : undefined}
              className="text-sm"
            >
              <span
                className={
                  isBestFinalLeg
                    ? 'font-bold text-success'
                    : 'font-medium text-ink'
                }
              >
                {finalLegTime !== null
                  ? formatSecondsToTime(finalLegTime)
                  : '-'}
              </span>
              {finalLegRank !== undefined && (
                <span className="ml-1 text-xs font-normal text-ink-muted">
                  ({finalLegRank})
                </span>
              )}
            </div>
          </TooltipTrigger>
          <SplitTimeTooltip
            title={t('Pages.Event.Splits.TooltipFinalLegFrom', {
              controlCode: competitor.splits.at(-1)?.controlCode ?? '',
            })}
            isBest={isBestFinalLeg}
            bestLabel={t('Pages.Event.Splits.TooltipFastestLeg')}
            diffToBest={finalLegLoss}
            leadOverNext={leads.final}
            reference="fastest"
            favorites={compare({ kind: 'final' })}
          />
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              data-split-time="finish"
              data-state={competitor.position === 1 ? 'leading' : undefined}
              className="mt-0.5 text-xs"
            >
              <span
                className={
                  competitor.position === 1
                    ? 'font-semibold text-info'
                    : 'text-ink-muted'
                }
              >
                {competitor.time ? formatSecondsToTime(competitor.time) : '-'}
              </span>
              {typeof competitor.position === 'number' && (
                <span className="ml-1 text-ink-muted">
                  ({competitor.position})
                </span>
              )}
            </div>
          </TooltipTrigger>
          <SplitTimeTooltip
            title={t('Pages.Event.Splits.TooltipCumulativeTimeAt', {
              controlCode: t('Pages.Event.Splits.Finish'),
            })}
            isBest={competitor.position === 1}
            bestLabel={t('Pages.Event.Splits.TooltipLeadingAtPoint')}
            diffToBest={competitor.loss ?? null}
            leadOverNext={leads.finish}
            reference="leader"
            favorites={compare({ kind: 'finish' })}
          />
        </Tooltip>
      </TableCell>
    </TableRow>
  );
};
