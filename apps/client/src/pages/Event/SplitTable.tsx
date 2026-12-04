import { Alert } from '@/components/organisms';
import { Badge } from '@/components/ui/badge';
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
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Loader2,
  RotateCcw,
  User,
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
  'overflow-x-auto [&_table]:text-sm [&_th]:h-7 sm:[&_th]:h-8 [&_th]:px-1.5 sm:[&_th]:px-2 [&_th]:text-xs [&_td]:px-1.5 sm:[&_td]:px-2 [&_td]:py-0.5 sm:[&_td]:py-1 [&_td]:text-sm';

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

const getLossColorClass = (lossLevel: string): string => {
  switch (lossLevel) {
    case 'significant':
      return 'bg-warning/10 border-warning/40 text-warning';
    case 'major':
      return 'bg-error/10 border-error/40 text-error';
    case 'critical':
      return 'bg-error/20 border-error/70 text-error font-semibold';
    default:
      return 'bg-surface border-line';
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

    case 'final-leg': {
      const lastSplitTime = competitor.splits.at(-1)?.time;
      const finishTime = competitor.time;
      if (lastSplitTime && finishTime) {
        return finishTime - lastSplitTime;
      }
      return Infinity;
    }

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
      return <ArrowUpDown className="h-3 w-3" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="h-3 w-3" />
    ) : (
      <ArrowDown className="h-3 w-3" />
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

  return (
    <ResultsViewport splits error={error}>
      <TooltipProvider>
        <Card className="w-full">
          {/* Sorting Controls */}
          <div className="p-2 sm:p-4 border-b border-line bg-surface flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-sm text-muted-foreground">
                {t('Pages.Event.Splits.SortedBy')}
              </span>
              <Badge variant="secondary" className="font-medium">
                {t('Pages.Event.Splits.SortSummary', {
                  direction: t(
                    sortConfig.direction === 'asc'
                      ? 'Pages.Event.Splits.SortDirectionAsc'
                      : 'Pages.Event.Splits.SortDirectionDesc'
                  ),
                  field: getSortFieldLabel(sortConfig.field),
                })}
              </Badge>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="sm:hidden h-9"
                aria-pressed={showClubs}
                onClick={() => setShowClubs(value => !value)}
              >
                {t('Pages.Event.Splits.ShowClubs')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label={t('Pages.Event.Splits.ResetSort')}
                onClick={resetSorting}
                className="h-8 gap-1"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">
                  {t('Pages.Event.Splits.ResetSort')}
                </span>
              </Button>
            </div>
          </div>

          <div data-result-scroll className={mobileResultsTableClassName}>
            <Table
              data-show-clubs={showClubs}
              style={{
                width: `calc(var(--split-rank-width) + var(--split-name-width) + 192px + ${controlCodes.length + 1} * var(--split-data-width))`,
              }}
            >
              <colgroup>
                <col style={{ width: 'var(--split-rank-width)' }} />
                <col style={{ width: 'var(--split-name-width)' }} />
                <col style={{ width: 96 }} />
                <col style={{ width: 96 }} />
                {controlCodes.map((_, index) => (
                  <col
                    key={index}
                    style={{ width: 'var(--split-data-width)' }}
                  />
                ))}
                <col style={{ width: 'var(--split-data-width)' }} />
              </colgroup>
              <TableHeader>
                <TableRow className="bg-surface">
                  {/* Position Column */}
                  <TableHead className="w-12 text-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSort('position')}
                      className="h-8 px-0 sm:px-3 font-medium hover:bg-muted"
                    >
                      <span className="mr-1">#</span>
                      {getSortIcon('position')}
                    </Button>
                  </TableHead>

                  <TableHead className="min-w-[140px]">
                    {t('Pages.Event.Splits.Competitor')}
                  </TableHead>

                  {/* Finish Time Column */}
                  <TableHead className="w-20 text-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSort('time')}
                      className="h-8 font-medium hover:bg-muted"
                    >
                      <span className="mr-1">
                        {t('Pages.Event.Splits.Finish')}
                      </span>
                      {getSortIcon('time')}
                    </Button>
                  </TableHead>

                  {/* Loss Column */}
                  <TableHead className="w-20 text-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSort('loss')}
                      className="h-8 font-medium hover:bg-muted"
                    >
                      <span className="mr-1">
                        {t('Pages.Event.Splits.Loss')}
                      </span>
                      {getSortIcon('loss')}
                    </Button>
                  </TableHead>

                  {/* Leg Columns */}
                  {controlCodes.map((code, i) => (
                    <TableHead key={i} className="text-center min-w-[110px]">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleSort(`leg-${i}`)}
                        className="h-8 font-medium hover:bg-muted p-1"
                      >
                        <span
                          className="mr-1 text-xs tabular-nums"
                          title={t('Pages.Event.Splits.SortFieldLeg', {
                            number: i + 1,
                          })}
                        >
                          {code}
                        </span>
                        {getSortIcon(`leg-${i}`)}
                      </Button>
                    </TableHead>
                  ))}

                  {/* Final Leg Column */}
                  <TableHead className="text-center min-w-[100px]">
                    <div className="flex flex-col text-xs">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleSort('final-leg')}
                        className="h-8 font-medium hover:bg-muted p-1"
                      >
                        <span className="mr-1 text-xs">
                          {t('Pages.Event.Splits.FinalLeg')}
                        </span>
                        {getSortIcon('final-leg')}
                      </Button>
                      <span className="text-muted-foreground font-normal">
                        ({t('Pages.Event.Splits.Finish')})
                      </span>
                    </div>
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
                    showClubs={showClubs}
                  />
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Legend */}
          <div className="p-4 border-t border-line bg-surface">
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 bg-success/10 border border-success/40 rounded-sm" />
                <span>{t('Pages.Event.Splits.LegendFastestLegTime')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 bg-info/10 border border-info/40 rounded-sm" />
                <span>{t('Pages.Event.Splits.LegendBestCumulativeTime')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 bg-warning/10 border border-warning/40 rounded-sm" />
                <span>
                  {t('Pages.Event.Splits.LegendSignificantDeviation')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 bg-error/10 border border-error/40 rounded-sm" />
                <span>{t('Pages.Event.Splits.LegendMajorDeviation')}</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 bg-error/20 border border-error/70 rounded-sm" />
                <span>{t('Pages.Event.Splits.LegendCriticalDeviation')}</span>
              </div>
            </div>
          </div>
        </Card>
      </TooltipProvider>
    </ResultsViewport>
  );
};

// Sub-components (CompetitorRow remains the same as in your original code)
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
  showClubs,
}) => {
  const { t } = useTranslation();
  const competitorStats = competitorLossStats[competitor.id];

  return (
    <TableRow className="group hover:bg-surface transition-colors">
      <TableCell className="text-center font-medium">
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="flex items-center justify-center">
              {competitor.position}
              {typeof competitor.position === 'number' && '.'}
            </div>
          </TooltipTrigger>
          {competitor.positionTooltip && (
            <TooltipContent>
              <p>{competitor.positionTooltip}</p>
            </TooltipContent>
          )}
        </Tooltip>
      </TableCell>

      <TableCell>
        <div className="flex items-start gap-1">
          <FavoriteCompetitorButton
            competitorId={competitor.id}
            className="hidden sm:inline-flex"
          />
          <div className="flex flex-col min-w-0">
            <MobileCompetitorActions competitor={competitor} />
            <div className="hidden sm:flex items-center gap-2">
              <User className="w-3 h-3 text-muted-foreground flex-shrink-0" />
              <span className="font-medium truncate">
                <CompetitorName competitor={competitor} />
              </span>
            </div>
            <span
              title={competitor.organisation}
              className={`${showClubs ? 'block' : 'hidden'} sm:block truncate text-xs text-muted-foreground`}
            >
              {competitor.organisation}
            </span>
          </div>
        </div>
      </TableCell>

      <TableCell className="text-center tabular-nums text-sm font-semibold">
        {competitor.time ? formatSecondsToTime(competitor.time) : '-'}
      </TableCell>

      <TableCell className="text-center tabular-nums text-sm">
        {competitor.loss && competitor.loss > 0 ? (
          <Badge variant="outline" className="text-xs font-medium">
            +{formatSecondsToTime(competitor.loss)}
          </Badge>
        ) : (
          '-'
        )}
      </TableCell>

      {/* Leg Times */}
      {controlCodes.map((code, index) => {
        const legTime = getLegTime(competitor.splits, index);
        const legPosition = legPositions[index]?.[competitor.id];
        const splitPosition = splitPositions[index]?.[competitor.id];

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
          <TableCell key={index} className="text-center p-2">
            <div className="flex flex-col gap-1.5">
              {/* Leg Time */}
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
                    className={`
                      flex flex-wrap items-baseline justify-center gap-x-1 text-sm whitespace-normal tabular-nums px-1.5 py-1 rounded-md border font-medium sm:px-2 sm:py-1.5
                      transition-colors
                      ${
                        isBestLeg
                          ? 'bg-success/10 border-success/40 text-success font-semibold'
                          : showLossWarning
                            ? getLossColorClass(lossLevel)
                            : 'bg-surface border-line'
                      }
                    `}
                  >
                    {legTime ? formatSecondsToTime(legTime) : '-'}
                    {legPosition && (
                      <span className="text-xs whitespace-nowrap opacity-70">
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

                  {!showLossWarning &&
                    bestTime !== null &&
                    legTime !== null && (
                      <p className="text-xs mt-1 text-muted-foreground">
                        {t('Pages.Event.Splits.TooltipLossToBest', {
                          time: formatSecondsToTime(legTime - bestTime),
                        })}
                      </p>
                    )}
                </TooltipContent>
              </Tooltip>

              {/* Split Time */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    data-split-time="cumulative"
                    data-state={isBestSplit ? 'leading' : undefined}
                    className={`
                      flex flex-wrap items-baseline justify-center gap-x-1 text-sm whitespace-normal tabular-nums px-1.5 py-1 rounded-md border sm:px-2 sm:py-1.5
                      transition-colors
                      ${
                        isBestSplit
                          ? 'bg-info/10 border-info/40 text-info font-semibold'
                          : 'bg-background border-line'
                      }
                    `}
                  >
                    {competitor.splits[index]?.time
                      ? formatSecondsToTime(competitor.splits[index].time)
                      : '-'}
                    {splitPosition && (
                      <span className="text-xs whitespace-nowrap opacity-70">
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
            </div>
          </TableCell>
        );
      })}

      {/* Final Leg */}
      <TableCell className="text-center p-2">
        <div
          data-split-time="final"
          className="rounded-md border border-line bg-surface px-1.5 py-1 tabular-nums text-sm font-medium sm:px-2 sm:py-1.5"
        >
          {(() => {
            const lastSplitTime = competitor.splits.at(-1)?.time;
            const finishTime = competitor.time;
            if (lastSplitTime && finishTime) {
              const finalLegTime = finishTime - lastSplitTime;
              return formatSecondsToTime(finalLegTime);
            }
            return '-';
          })()}
        </div>
      </TableCell>
    </TableRow>
  );
};
