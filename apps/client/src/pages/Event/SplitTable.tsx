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
import { FavoriteCompetitorButton } from './FavoriteCompetitorButton';
import { MobileCompetitorActions } from './ResultCompetitorName';
import { ResultsViewport } from './ResultsViewport';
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

const getLossTooltip = (
  t: TFunction,
  loss: number,
  averageLoss: number,
  standardDeviation: number,
  lossLevel: string,
  bestTime: number | null,
  legTime: number | null
): string => {
  const lossToBest =
    bestTime !== null && legTime !== null
      ? t('Pages.Event.Splits.TooltipLossToBest', {
          time: formatSecondsToTime(legTime - bestTime),
        })
      : '';

  if (standardDeviation === 0) {
    return (
      lossToBest ||
      t('Pages.Event.Splits.TooltipTimeLoss', {
        time: formatSecondsToTime(loss),
      })
    );
  }

  const deviation = (loss - averageLoss) / standardDeviation;
  const deviationParams = {
    time: formatSecondsToTime(loss),
    deviation: deviation.toFixed(1),
  };
  const levels = {
    significant: t(
      'Pages.Event.Splits.TooltipSignificantDeviation',
      deviationParams
    ),
    major: t('Pages.Event.Splits.TooltipMajorDeviation', deviationParams),
    critical: t('Pages.Event.Splits.TooltipCriticalDeviation', deviationParams),
    none: t('Pages.Event.Splits.TooltipTimeLossDeviation', deviationParams),
  };

  const baseMessage = levels[lossLevel as keyof typeof levels] || levels.none;
  return lossToBest ? `${baseMessage}\n${lossToBest}` : baseMessage;
};

/** Time from the last recorded control to the finish, if both are known. */
const getFinalLegTime = (competitor: Competitor): number | null => {
  const lastSplitTime = competitor.splits.at(-1)?.time;
  return lastSplitTime && competitor.time
    ? competitor.time - lastSplitTime
    : null;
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
      <Alert severity="info" variant="outlined">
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
              <TooltipContent className="max-w-[300px] whitespace-pre-line">
                <p>
                  {t('Pages.Event.Splits.TooltipLegTimeTo', {
                    controlCode: code,
                  })}
                </p>
                {isBestLeg && (
                  <p className="text-xs mt-1 font-semibold">
                    {t('Pages.Event.Splits.TooltipFastestLeg')}
                  </p>
                )}
                {showLossWarning && competitorStats && (
                  <p className="text-xs mt-1 font-semibold">
                    {getLossTooltip(
                      t,
                      legLoss!,
                      competitorStats.averageLoss,
                      competitorStats.standardDeviation,
                      lossLevel,
                      bestTime,
                      legTime
                    )}
                  </p>
                )}

                {!showLossWarning && bestTime !== null && legTime !== null && (
                  <p className="text-xs mt-1 text-muted-foreground">
                    {t('Pages.Event.Splits.TooltipLossToBest', {
                      time: formatSecondsToTime(legTime - bestTime),
                    })}
                  </p>
                )}
              </TooltipContent>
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
              <TooltipContent>
                <p>
                  {t('Pages.Event.Splits.TooltipCumulativeTimeAt', {
                    controlCode: code,
                  })}
                </p>
                {isBestSplit && (
                  <p className="text-xs mt-1 font-semibold">
                    {t('Pages.Event.Splits.TooltipLeadingAtPoint')}
                  </p>
                )}
              </TooltipContent>
            </Tooltip>
          </TableCell>
        );
      })}

      {/* Final Leg */}
      <TableCell className="px-2 py-1 text-right tabular-nums leading-tight">
        <div
          data-split-time="final"
          data-state={isBestFinalLeg ? 'fastest' : undefined}
          className="text-sm"
        >
          <span
            className={
              isBestFinalLeg ? 'font-bold text-success' : 'font-medium text-ink'
            }
          >
            {finalLegTime !== null ? formatSecondsToTime(finalLegTime) : '-'}
          </span>
          {finalLegRank !== undefined && (
            <span className="ml-1 text-xs font-normal text-ink-muted">
              ({finalLegRank})
            </span>
          )}
        </div>
        {finalLegLoss !== null && (
          <div
            data-split-loss="final"
            className="mt-0.5 text-xs text-ink-muted"
          >
            {finalLegLoss > 0 ? `+${formatSecondsToTime(finalLegLoss)}` : '-'}
          </div>
        )}
      </TableCell>
    </TableRow>
  );
};
