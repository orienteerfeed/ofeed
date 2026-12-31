import { ReactionSummary } from './reactions/ReactionSummary';
import { ReactionsProvider, useReactions } from './reactions/ReactionsProvider';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatSecondsToTime, formatTimeToHms } from '@/lib/date';
import { cn } from '@/lib/utils';
import { Event, EventClass } from '@/types/event';
import { gql } from '@apollo/client';
import { useQuery, useSubscription } from '@apollo/client/react';
import { useNavigate } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import {
  ChevronDown,
  Loader2,
  Printer,
  Radio,
  RefreshCw,
  Star,
  Users,
  WifiOff,
} from 'lucide-react';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, CountryFlag, Tooltip } from '../../components/atoms';
import { Alert } from '../../components/organisms';
import { getMobileCompetitorName } from './CompetitorName';
import { ResultCompetitorName } from './ResultCompetitorName';
import { ClassSidebar } from './ClassSelect';
import { useEventFavorites } from './EventFavoritesProvider';
import { EventFavoritesView } from './EventFavoritesView';
import { EventCategorySwitcher } from './EventCategorySwitcher';
import { formatLiveFeedAgo } from './live-feed.utils';
import { LiveResultsView } from './LiveResultsView';
import { ResultsViewport } from './ResultsViewport';
import { useRetainedResultData } from './useRetainedResultData';
import { MobileClubName } from './MobileClubName';
import {
  CategoryPrintReport,
  type CategoryPrintRow,
} from './CategoryPrintReport';
import {
  compareByStatusPriorityThenName,
  formatResultListRank,
  getResultStatusDisplay,
  getResultStatusLabel,
  getResultStatusPriority,
  isUnorderedResultListMode,
  shouldDisplayResultTimeLoss,
  shouldDisplayResultTimes,
} from './result-list.utils';
import { computeRelayCumulativeStandings } from './relay-results.utils';
import { hasDisplayableCourseClimb } from '@/lib/course-info';
import {
  computeLoss,
  hasValidRaceTime,
  rankByTime,
  formatSignedLoss,
  type TimedEntry,
  type TimeRanking,
} from './result-ranking.utils';
import {
  buildRadioBestTimes,
  buildRadioRanks,
  getProvisionalFinishTime,
  getRadioTime,
  getRunningRadioCode,
  isProvisionallyPlaced,
  placeProvisional,
  type RadioSplit,
} from './radio-ranking.utils';
import { WinnerNotification } from './WinnerNotifications';

const CLUB_SHEET_MIN_HEIGHT = 200;
const CLUB_SHEET_DEFAULT_RATIO = 0.8;
const CLUB_SHEET_MAX_RATIO = 0.9;
const CLUB_SHEET_DISMISS_THRESHOLD = 56;

const getClubSheetDefaultHeight = () =>
  typeof window !== 'undefined'
    ? Math.round(window.innerHeight * CLUB_SHEET_DEFAULT_RATIO)
    : 600;

const getClubSheetMaxHeight = () =>
  typeof window !== 'undefined'
    ? Math.round(window.innerHeight * CLUB_SHEET_MAX_RATIO)
    : 800;

const mobileResultsTableClassName =
  'overflow-x-auto [&_table]:text-sm [&_th]:h-7 sm:[&_th]:h-8 [&_th]:px-1.5 sm:[&_th]:px-2 [&_th]:text-xs [&_td]:px-1.5 sm:[&_td]:px-2 [&_td]:py-0.5 sm:[&_td]:py-1 [&_td]:text-sm';

const getActiveTimeState = (
  startTime: string | undefined,
  currentTime: number
): { value: string; className: string } => {
  if (!startTime) {
    return { value: '-', className: 'text-muted-foreground' };
  }

  try {
    const start = new Date(startTime).getTime();

    if (Number.isNaN(start)) {
      return { value: '-', className: 'text-muted-foreground' };
    }

    const elapsedSeconds = Math.floor((currentTime - start) / 1000);

    if (elapsedSeconds < 0) {
      const secondsUntilStart = Math.abs(elapsedSeconds);
      const className =
        secondsUntilStart <= 5
          ? 'animate-pulse font-semibold text-warning'
          : 'text-muted-foreground';

      return {
        value: `- ${formatSecondsToTime(secondsUntilStart)}`,
        className,
      };
    }

    const className =
      elapsedSeconds <= 5
        ? 'animate-pulse font-semibold text-success'
        : 'text-muted-foreground';

    return {
      value: formatSecondsToTime(elapsedSeconds),
      className,
    };
  } catch {
    return { value: '-', className: 'text-muted-foreground' };
  }
};

// GraphQL queries and subscriptions
const COMPETITORS_BY_CLASS_UPDATED = gql`
  subscription CompetitorsByClassUpdated($classId: Int!) {
    competitorsByClassUpdated(classId: $classId) {
      id
      firstname
      lastname
      registration
      bibNumber
      organisationId
      organisation
      card
      startTime
      finishTime
      time
      rankingPoints
      rankingReferenceValue
      countsTowardsRanking
      countsTowardsRankingReason
      status
      lateStart
      note
      leg
      teamId
      team {
        id
        name
      }
      radioSplits {
        controlCode
        time
      }
    }
  }
`;

const CLASS_RADIO_CONTROL_CODES = gql`
  query ClassRadioControlCodes($classId: Int!) {
    classRadioControlCodes(classId: $classId)
  }
`;

const NO_RADIO_CODES: readonly string[] = [];
const RADIO_CODES_POLL_INTERVAL_MS = 60_000;

const ORGANISATIONS = gql`
  query OrganisationNames($eventId: String!) {
    organisationNames(eventId: $eventId) {
      id
      name
      countryCode
      country
      competitors
    }
  }
`;

/** `$isRelay` gates the class-wide relay payload (names, legs, teams) that only
 *  the relay overall table needs — individual events keep the slim selection. */
const COMPETITORS_BY_ORGANISATION = gql`
  query CompetitorsByOrganisation(
    $eventId: String!
    $organisationId: Int!
    $isRelay: Boolean!
  ) {
    competitorsByOrganisation(
      eventId: $eventId
      organisationId: $organisationId
    ) {
      id
      firstname
      lastname
      registration
      bibNumber
      organisationId
      organisation
      card
      startTime
      finishTime
      time
      leg
      teamId
      rankingPoints
      rankingReferenceValue
      countsTowardsRanking
      countsTowardsRankingReason
      status
      lateStart
      note
      class {
        id
        name
        resultListMode
        competitors {
          id
          time
          status
          ... on Competitor @include(if: $isRelay) {
            firstname
            lastname
            organisation
            leg
            teamId
            team {
              id
              name
            }
          }
        }
      }
    }
  }
`;

// Type definitions
interface CompetitorsByClassUpdatedResponse {
  competitorsByClassUpdated: Competitor[];
}

interface ClassRadioControlCodesResponse {
  classRadioControlCodes: string[];
}

export type ResultsViewMode = 'category' | 'club' | 'live' | 'favorites';
type ViewMode = ResultsViewMode;

interface EventResultsViewProps {
  t: TFunction;
  event: Event;
  /** Mode to open with, e.g. `favorites` from a notification link. */
  initialViewMode?: ResultsViewMode;
}
type CzechRankingType = 'FOREST' | 'SPRINT' | null;

interface Competitor {
  id: string;
  firstname: string;
  lastname: string;
  registration: string;
  bibNumber?: string;
  organisationId?: number | null;
  organisation: string;
  card?: string;
  startTime?: string;
  finishTime?: string;
  time?: number;
  rankingPoints?: number;
  rankingReferenceValue?: number;
  countsTowardsRanking?: boolean | null;
  countsTowardsRankingReason?: string | null;
  status: string;
  lateStart?: boolean;
  note?: string;
  leg?: number;
  teamId?: number;
  team?: { id: number; name: string } | null;
  radioSplits?: RadioSplit[] | null;
}

interface ProcessedCompetitor extends Competitor {
  position?: number | string | undefined;
  positionTooltip?: string | undefined;
  loss?: number | undefined;
  /** Rank at each radio control the competitor has a time at, by code. */
  radioRankByCode?: Map<string, number>;
  /** Positive loss to the best time at each radio control, by code. */
  radioLossByCode?: Map<string, number>;
}

interface OrganisationsResponse {
  organisationNames: Organisation[];
}

interface CompetitorsByOrganisationResponse {
  competitorsByOrganisation: Competitor[];
}

interface Organisation {
  id: number;
  name: string;
  countryCode?: string | null;
  country?: string | null;
  competitors: number;
}

interface ClubRunner {
  id: string;
  firstname: string;
  lastname: string;
  class: string;
  time: string;
  status: string;
  position: number | string;
  leg?: number | undefined;
  startTime?: string | undefined;
  loss?: number | undefined;
  classId?: string | undefined;
  resultListMode?: string | null | undefined;
}

interface ProcessedClubResult {
  clubId: number;
  club: string;
  countryCode: string;
  country: string;
  runners: ClubRunner[];
}

/** One class block of the club view for multi-leg disciplines: the club's teams
 *  as they stand in the class-wide relay table. */
interface ClubRelaySection {
  className: string;
  teams: TeamResult[];
}

/** Space kept above the results when jumping to them (navbar + gap). */
const RESULTS_SCROLL_OFFSET_PX = 88;

export const EventResultsView = ({
  t,
  event,
  initialViewMode = 'category',
}: EventResultsViewProps) => {
  const isRelay = event.relay;
  const navigate = useNavigate();
  const czechRankingType: CzechRankingType =
    event.discipline === 'SPRINT'
      ? 'SPRINT'
      : event.discipline === 'MIDDLE' ||
          event.discipline === 'LONG' ||
          event.discipline === 'NIGHT'
        ? 'FOREST'
        : null;
  const isCzechRankingDiscipline = czechRankingType !== null;

  // Get current search params
  const searchParams = new URLSearchParams(window.location.search);
  const classFromUrl = searchParams.get('class');

  // Load selected class from URL parameter or use first available class
  const initialClass = classFromUrl || event.classes?.[0]?.name || '';

  const [selectedClass, setSelectedClass] = useState(initialClass);
  const [viewMode, setViewModeState] = useState<ViewMode>(initialViewMode);
  const favorites = useEventFavorites();
  // Favorites is offered only with a selection; it stays while open so that
  // removing the last favorite shows the empty state instead of jumping away.
  const showFavoritesMode = !!favorites?.ids.size || viewMode === 'favorites';
  // Keep `view=favorites` in the URL in step with the mode (deep links, reload).
  const setViewMode = useCallback(
    (mode: ViewMode) => {
      setViewModeState(mode);
      const params = new URLSearchParams(window.location.search);
      if (mode === 'favorites') params.set('view', 'favorites');
      else params.delete('view');
      void navigate({
        to: window.location.pathname,
        search: Object.fromEntries(params),
        replace: true,
        resetScroll: false,
      });
    },
    [navigate]
  );
  const { t: tLocal } = useTranslation();
  const [selectedClubId, setSelectedClubId] = useState<number | null>(null);
  const [isClubSheetOpen, setIsClubSheetOpen] = useState(false);
  const [clubSheetHeight, setClubSheetHeight] = useState(
    getClubSheetDefaultHeight
  );
  const [isClubSheetDragging, setIsClubSheetDragging] = useState(false);
  const clubDragState = useRef<{ startY: number; startHeight: number } | null>(
    null
  );

  useEffect(() => {
    if (isClubSheetOpen) setClubSheetHeight(getClubSheetDefaultHeight());
  }, [isClubSheetOpen]);

  const handleClubDragStart = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      clubDragState.current = {
        startY: e.clientY,
        startHeight: clubSheetHeight,
      };
      setIsClubSheetDragging(true);
    },
    [clubSheetHeight]
  );

  const handleClubDragMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!clubDragState.current) return;
      const delta = clubDragState.current.startY - e.clientY;
      const next = clubDragState.current.startHeight + delta;
      if (next < CLUB_SHEET_MIN_HEIGHT - CLUB_SHEET_DISMISS_THRESHOLD) {
        clubDragState.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        setIsClubSheetDragging(false);
        setIsClubSheetOpen(false);
        return;
      }
      setClubSheetHeight(
        Math.min(getClubSheetMaxHeight(), Math.max(CLUB_SHEET_MIN_HEIGHT, next))
      );
    },
    []
  );

  const handleClubDragEnd = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      clubDragState.current = null;
      setIsClubSheetDragging(false);
    },
    []
  );
  const [categoryCompetitorsCount, setCategoryCompetitorsCount] =
    useState<number>(0);
  const [isCategoryLoading, setIsCategoryLoading] = useState(false);

  // Get current class object
  const currentClass = event.classes?.find(cls => cls.name === selectedClass);

  // Get class ID from class name
  const selectedClassId = currentClass?.id;

  // When the class or club changes while the page is scrolled past the start
  // of the results, jump back to it so a short list is not left above the
  // window. The first render never scrolls.
  const resultsLayoutRef = useRef<HTMLDivElement>(null);
  const previousSelectionRef = useRef<string | null>(null);
  const selectionKey = `${viewMode}:${
    viewMode === 'club' ? (selectedClubId ?? '') : (selectedClassId ?? '')
  }`;
  useEffect(() => {
    const previous = previousSelectionRef.current;
    previousSelectionRef.current = selectionKey;
    if (previous === null || previous === selectionKey) return;
    const layout = resultsLayoutRef.current;
    if (!layout) return;
    const top = layout.getBoundingClientRect().top;
    if (top >= RESULTS_SCROLL_OFFSET_PX) return;
    window.scrollTo({ top: window.scrollY + top - RESULTS_SCROLL_OFFSET_PX });
  }, [selectionKey]);

  useEffect(() => {
    setCategoryCompetitorsCount(0);
  }, [selectedClassId]);

  useEffect(() => {
    if (viewMode !== 'category') {
      setIsCategoryLoading(false);
      setCategoryCompetitorsCount(0);
    }
  }, [viewMode]);

  const {
    data: incomingOrganisationsData,
    loading: organisationsLoading,
    error: organisationsError,
  } = useQuery<OrganisationsResponse>(ORGANISATIONS, {
    variables: { eventId: event.id },
    pollInterval: 15000,
    notifyOnNetworkStatusChange: false,
    skip: viewMode !== 'club',
  });

  const organisationsData = useRetainedResultData(
    event.id,
    incomingOrganisationsData
  );

  // Synchronize URL when selectedClass changes
  useEffect(() => {
    if (selectedClass && selectedClass !== classFromUrl) {
      const newSearchParams = new URLSearchParams(window.location.search);
      newSearchParams.set('class', selectedClass);

      navigate({
        to: window.location.pathname,
        search: Object.fromEntries(newSearchParams),
        replace: true,
      });
    }
  }, [selectedClass, classFromUrl, navigate]);

  const handleClassIdChange = (classId: number) => {
    const classItem = event.classes?.find(cls => cls.id === classId);
    if (classItem) setSelectedClass(classItem.name);
  };

  const viewOptions: Array<{
    mode: ViewMode;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      mode: 'category',
      label: t('Pages.Event.Results.View.Category'),
      icon: null,
    },
    { mode: 'club', label: t('Pages.Event.Tabs.Club'), icon: null },
    {
      mode: 'live',
      label: t('Pages.Event.Tabs.Live'),
      icon: (
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-live"
        />
      ),
    },
    ...(showFavoritesMode
      ? [
          {
            mode: 'favorites' as const,
            label: t('Favorites.Title'),
            icon: <Star aria-hidden="true" className="size-3.5 shrink-0" />,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col h-full">
      <WinnerNotification
        eventId={event.id}
        categoryNames={(event.classes ?? [])
          .filter(c => !c.resultListMode || c.resultListMode === 'Default')
          .map(c => c.name)}
      />
      <div className="no-print sticky top-0 z-10 bg-background pb-2 mb-2">
        <div className="flex flex-wrap-reverse items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {viewMode === 'club' && (
              // Mobile/tablet club picker; desktop uses the club sidebar.
              <div className="lg:hidden">
                <Sheet open={isClubSheetOpen} onOpenChange={setIsClubSheetOpen}>
                  <SheetTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 px-3 gap-1.5 min-w-[120px] bg-transparent"
                      disabled={
                        organisationsLoading ||
                        !organisationsData?.organisationNames?.length
                      }
                    >
                      <Users aria-hidden="true" className="size-4 shrink-0" />
                      <span className="text-sm font-semibold truncate max-w-[14rem]">
                        {organisationsData?.organisationNames?.find(
                          org => org.id === selectedClubId
                        )?.name || tLocal('Pages.Event.ClubSelect.Title')}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                    </Button>
                  </SheetTrigger>
                  <SheetContent
                    side="bottom"
                    className="w-full rounded-t-2xl flex flex-col overflow-hidden p-0"
                    style={{
                      height: clubSheetHeight,
                      maxHeight: '90vh',
                      transition: isClubSheetDragging
                        ? 'none'
                        : 'height 200ms ease',
                    }}
                  >
                    <SheetHeader className="text-left shrink-0 px-6 pt-2">
                      <div
                        role="separator"
                        aria-orientation="horizontal"
                        aria-label={tLocal(
                          'Pages.Event.ClassSelect.ResizePanel'
                        )}
                        onPointerDown={handleClubDragStart}
                        onPointerMove={handleClubDragMove}
                        onPointerUp={handleClubDragEnd}
                        onPointerCancel={handleClubDragEnd}
                        className={cn(
                          'group flex w-full touch-none cursor-row-resize select-none flex-col items-center pb-1 pt-1',
                          isClubSheetDragging && 'cursor-grabbing'
                        )}
                      >
                        <span className="h-1.5 w-12 rounded-full bg-line-strong/60 transition-colors group-hover:bg-line-strong" />
                      </div>
                      <SheetTitle className="text-xl font-bold">
                        {tLocal('Pages.Event.ClubSelect.Title')}
                      </SheetTitle>
                      <SheetDescription className="text-muted-foreground mt-1">
                        {tLocal('Pages.Event.ClubSelect.Description')}
                      </SheetDescription>
                    </SheetHeader>

                    <div className="flex-1 overflow-y-auto px-6 pb-6">
                      {organisationsLoading && (
                        <div className="flex items-center justify-center py-12">
                          <Loader2 className="w-6 h-6 animate-spin mr-2" />
                          <span>{t('Pages.Event.Results.LoadingClubs')}</span>
                        </div>
                      )}

                      {!organisationsLoading &&
                        organisationsData?.organisationNames?.length && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 pb-4">
                            {organisationsData.organisationNames.map(org => (
                              <Button
                                key={org.id}
                                variant={
                                  selectedClubId === org.id
                                    ? 'default'
                                    : 'outline'
                                }
                                aria-pressed={selectedClubId === org.id}
                                className="h-auto min-h-[80px] flex flex-col items-center justify-center p-3 text-center"
                                onClick={() => {
                                  setSelectedClubId(org.id);
                                  setIsClubSheetOpen(false);
                                }}
                              >
                                <div className="flex flex-col items-center justify-center w-full gap-1">
                                  <span className="text-sm font-semibold leading-tight break-words text-center w-full">
                                    {org.name}
                                  </span>
                                  <Badge
                                    variant="secondary"
                                    className="text-xs font-normal tabular-nums"
                                  >
                                    {tLocal(
                                      'Pages.Event.Results.RunnersCount',
                                      {
                                        count: org.competitors,
                                      }
                                    )}
                                  </Badge>
                                </div>
                              </Button>
                            ))}
                          </div>
                        )}

                      {!organisationsLoading &&
                        !organisationsData?.organisationNames?.length && (
                          <div className="text-center py-12 text-muted-foreground">
                            {tLocal('Pages.Event.ClubSelect.NoClubs')}
                          </div>
                        )}
                    </div>

                    <div className="border-t px-6 pt-4 pb-4 shrink-0">
                      <Button
                        variant="ghost"
                        className="w-full"
                        onClick={() => setIsClubSheetOpen(false)}
                      >
                        {tLocal('Pages.Event.ClubSelect.Cancel')}
                      </Button>
                    </div>
                  </SheetContent>
                </Sheet>
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label={t('Pages.Event.Results.View.Label')}
            className="grid w-full auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-surface p-0.5 sm:inline-grid sm:w-auto"
          >
            {viewOptions.map(option => (
              <button
                key={option.mode}
                type="button"
                aria-pressed={viewMode === option.mode}
                onClick={() => setViewMode(option.mode)}
                className={cn(
                  'inline-flex h-8 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[3px] px-2 text-sm sm:px-3 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  viewMode === option.mode
                    ? 'bg-raised font-semibold text-ink shadow-sm'
                    : 'text-ink-muted hover:text-ink'
                )}
              >
                {option.icon}
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Category View - multi-leg disciplines get the relay tables instead */}
      {viewMode === 'category' && isRelay && (
        <RelayResultsView
          t={t}
          event={event}
          selectedClass={selectedClass}
          setSelectedClass={setSelectedClass}
        />
      )}
      {viewMode === 'category' && !isRelay && selectedClassId && (
        <div
          ref={resultsLayoutRef}
          className="lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-10 print:block"
        >
          {event.classes && (
            <ClassSidebar
              classes={event.classes}
              selectedClass={selectedClassId}
              onClassChange={handleClassIdChange}
              selectedCount={categoryCompetitorsCount || null}
              className="no-print hidden lg:sticky lg:top-22 lg:flex lg:self-start"
            />
          )}
          <div className="flex min-w-0 flex-col gap-3">
            {event.classes && currentClass && (
              <EventCategorySwitcher
                classes={event.classes}
                selectedClass={selectedClassId}
                onClassChange={handleClassIdChange}
                currentClass={currentClass}
                loading={isCategoryLoading}
                className="lg:hidden"
              />
            )}
            <ReactionsProvider eventId={event.id}>
              <CategoryResultsView
                key={`${event.id}:${selectedClassId}`}
                t={t}
                event={event}
                eventId={event.id}
                classId={selectedClassId}
                classInfo={currentClass}
                isLiveEvent={event.statusSummary?.primary === 'LIVE'}
                className={selectedClass}
                resultListMode={currentClass?.resultListMode}
                rankingType={czechRankingType}
                onSelectClub={clubId => {
                  if (clubId === null) return;
                  setSelectedClubId(clubId);
                  setViewMode('club');
                }}
                showRanking={
                  event.ranking &&
                  event.country?.countryCode === 'CZ' &&
                  isCzechRankingDiscipline &&
                  (selectedClass.startsWith('D20') ||
                    selectedClass.startsWith('D21') ||
                    selectedClass.startsWith('H20') ||
                    selectedClass.startsWith('H21'))
                }
                onCompetitorsCountChange={setCategoryCompetitorsCount}
                onLoadingChange={setIsCategoryLoading}
              />
            </ReactionsProvider>
          </div>
        </div>
      )}
      {viewMode === 'category' && !isRelay && !selectedClassId && (
        <Alert
          severity="warning"
          variant="outlined"
          title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
        >
          {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
            view: t('Pages.Event.Alert.ViewResults'),
          })}
        </Alert>
      )}

      {/* Club View */}
      {viewMode === 'club' && (
        // Same layout as the category view: sticky sidebar on desktop, the
        // results scroll with the page.
        <div
          ref={resultsLayoutRef}
          className="lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:gap-10 print:block"
        >
          {organisationsData?.organisationNames?.length ? (
            <ClassSidebar
              title={t('Pages.Event.Tabs.Club')}
              classes={organisationsData.organisationNames}
              selectedClass={selectedClubId}
              onClassChange={setSelectedClubId}
              selectedCount={
                organisationsData.organisationNames.find(
                  org => org.id === selectedClubId
                )?.competitors ?? null
              }
              className="no-print hidden lg:sticky lg:top-22 lg:flex lg:self-start"
            />
          ) : (
            <div className="hidden lg:block" />
          )}
          <div className="min-w-0">
            <ClubResultsView
              key={`${event.id}:${selectedClubId}`}
              t={t}
              eventId={event.id}
              isRelay={isRelay}
              selectedClubId={selectedClubId}
              setSelectedClubId={setSelectedClubId}
              organisationsData={organisationsData}
              organisationsLoading={organisationsLoading}
              organisationsError={organisationsError}
              onSelectClass={className => {
                setSelectedClass(className);
                setViewMode('category');
              }}
            />
          </div>
        </div>
      )}

      {viewMode === 'favorites' && <EventFavoritesView />}

      {viewMode === 'live' && (
        <LiveResultsView
          t={t}
          eventId={event.id}
          isRelay={isRelay}
          onSelectClass={className => {
            setSelectedClass(className);
            setViewMode('category');
          }}
          onSelectClub={clubId => {
            if (clubId === null) return;
            setSelectedClubId(clubId);
            setViewMode('club');
          }}
        />
      )}
    </div>
  );
};

// Category Results Component
interface CategoryResultsViewProps {
  t: TFunction;
  eventId: string;
  /** Event facts for the print-only report header. */
  event: Event;
  classId: number;
  /** Course facts shown in the class header (length, controls). */
  classInfo?: EventClass | undefined;
  /** Whether the event is running now; drives the "Live" wording. */
  isLiveEvent?: boolean;
  className: string;
  resultListMode?: string | null | undefined;
  rankingType?: CzechRankingType;
  onSelectClub: (clubId: number | null) => void;
  showRanking?: boolean;
  onCompetitorsCountChange?: (count: number) => void;
  onLoadingChange?: (loading: boolean) => void;
}

const CategoryResultsView = ({
  t,
  event,
  classId,
  classInfo,
  isLiveEvent = false,
  className: categoryName,
  resultListMode,
  rankingType = null,
  onSelectClub,
  showRanking,
  onCompetitorsCountChange,
  onLoadingChange,
}: CategoryResultsViewProps) => {
  const [competitors, setCompetitors] = useState<ProcessedCompetitor[]>([]);
  const [highlightedRows, setHighlightedRows] = useState<string[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(Date.now());
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const previousCompetitorsRef = React.useRef<Competitor[]>([]);
  const { i18n } = useTranslation();
  const reactions = useReactions();

  const { loading, error, data } =
    useSubscription<CompetitorsByClassUpdatedResponse>(
      COMPETITORS_BY_CLASS_UPDATED,
      {
        variables: { classId },
      }
    );

  // Polled so radio controls marked or unmarked during the race reach open views.
  const { data: radioCodesData, error: radioCodesError } =
    useQuery<ClassRadioControlCodesResponse>(CLASS_RADIO_CONTROL_CODES, {
      variables: { classId },
      pollInterval: RADIO_CODES_POLL_INTERVAL_MS,
    });
  const radioCodes = radioCodesData?.classRadioControlCodes ?? NO_RADIO_CODES;

  useEffect(() => {
    if (radioCodesError) {
      console.error('Failed to load radio controls:', radioCodesError);
    }
  }, [radioCodesError]);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  // Update current time every second for active competitors
  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  // Process competitors data
  useEffect(() => {
    if (data?.competitorsByClassUpdated) {
      const newCompetitors = data.competitorsByClassUpdated;

      // Highlight changes
      if (previousCompetitorsRef.current.length > 0) {
        const changedIds = newCompetitors
          .filter((newComp: Competitor) => {
            const prevComp = previousCompetitorsRef.current.find(
              prev => prev.id === newComp.id
            );
            return (
              prevComp && JSON.stringify(newComp) !== JSON.stringify(prevComp)
            );
          })
          .map((comp: Competitor) => comp.id);

        setHighlightedRows(changedIds);
        setTimeout(() => setHighlightedRows([]), 10000);
      }

      // Process and set competitors
      const processed = processCompetitors(
        newCompetitors,
        resultListMode,
        radioCodes
      );
      setCompetitors(processed);
      setLastUpdatedAt(Date.now());
      previousCompetitorsRef.current = newCompetitors;
    }
  }, [data, resultListMode, radioCodes]);

  useEffect(() => {
    onCompetitorsCountChange?.(competitors.length);
  }, [competitors.length, onCompetitorsCountChange]);

  const getCategoryTimeState = (
    competitor: ProcessedCompetitor
  ): { value: string; className: string; hideOnDesktop?: boolean } => {
    if (competitor.status === 'Active') {
      return getActiveTimeState(competitor.startTime, currentTime);
    }

    if (competitor.status === 'Inactive') {
      return {
        value: competitor.startTime
          ? formatTimeToHms(competitor.startTime)
          : '-',
        className: 'text-muted-foreground',
        hideOnDesktop: Boolean(competitor.startTime),
      };
    }

    const provisionalFinishTime = getProvisionalFinishTime(competitor);
    if (provisionalFinishTime !== undefined) {
      return {
        value: formatSecondsToTime(provisionalFinishTime),
        className: '',
      };
    }

    if (competitor.time !== undefined && competitor.time !== null) {
      return { value: formatSecondsToTime(competitor.time), className: '' };
    }

    return { value: '-', className: 'text-muted-foreground' };
  };

  const getRankingTypeLabel = (): string => {
    if (rankingType === 'FOREST') {
      return t('Pages.Event.Results.Ranking.ForestType');
    }

    if (rankingType === 'SPRINT') {
      return t('Pages.Event.Results.Ranking.SprintType');
    }

    return t('Pages.Event.Results.Ranking.GenericType');
  };

  const getRankingTooltipContent = (
    competitor: ProcessedCompetitor
  ): string => {
    const rankingTypeLabel = getRankingTypeLabel();

    if (competitor.countsTowardsRanking) {
      return t('Pages.Event.Results.Ranking.TooltipCounts', {
        rankingType: rankingTypeLabel,
      });
    }

    return t('Pages.Event.Results.Ranking.TooltipDoesNotCount', {
      rankingType: rankingTypeLabel,
    });
  };

  const renderClubButton = (
    clubName: string,
    clubId: number | null | undefined,
    className: string
  ): React.ReactNode => {
    if (!clubName || !clubId) {
      return null;
    }

    return (
      <button
        type="button"
        onClick={() => onSelectClub(clubId)}
        className={className}
        title={clubName}
      >
        {clubName}
      </button>
    );
  };

  const mobileClubWidthReference = competitors.reduce((longest, competitor) => {
    const name = getMobileCompetitorName(competitor);
    return name.length > longest.length ? name : longest;
  }, '');

  const showTimes = shouldDisplayResultTimes(resultListMode);
  const showTimeLoss = shouldDisplayResultTimeLoss(resultListMode);
  // Without radio columns the mobile table has room for full names and clubs.
  const roomyMobileNames = !showTimes || radioCodes.length === 0;

  const finishedCount = competitors.filter(
    competitor => competitor.status === 'OK'
  ).length;

  const header = (
    <CategoryHeader
      t={t}
      language={i18n.language}
      name={classInfo?.name ?? categoryName}
      length={classInfo?.course?.length ?? classInfo?.length}
      climb={classInfo?.course?.climb ?? classInfo?.climb}
      controls={classInfo?.controls}
      competitorsCount={competitors.length}
      finishedCount={finishedCount}
      isLiveEvent={isLiveEvent}
      hasError={Boolean(error)}
      lastUpdatedAt={lastUpdatedAt}
      currentTime={currentTime}
    />
  );

  if (loading && competitors.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        {header}
        <div
          role="status"
          className="flex items-center justify-center py-12 text-ink-muted"
        >
          <Loader2 aria-hidden="true" className="w-6 h-6 animate-spin mr-2" />
          <span>{t('Pages.Event.Results.Loading')}</span>
        </div>
      </div>
    );
  }

  if (error && competitors.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        {header}
        <Alert
          severity="error"
          variant="outlined"
          title={t('Pages.Event.Results.ErrorLoading')}
        >
          {error.message}
        </Alert>
      </div>
    );
  }

  if (!loading && competitors.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        {header}
        <Alert
          severity="info"
          variant="outlined"
          title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
        >
          {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
            view: t('Pages.Event.Alert.ViewResults'),
          })}
        </Alert>
      </div>
    );
  }

  const fastestRadioTimes = new Map<string, number>();
  for (const competitor of competitors) {
    for (const code of radioCodes) {
      if (competitor.radioRankByCode?.get(code) !== 1) continue;
      const radioTime = getRadioTime(competitor, code);
      if (radioTime !== undefined) fastestRadioTimes.set(code, radioTime);
    }
  }

  // Static rows for the print-only report (no live running times).
  const printRows: CategoryPrintRow[] = competitors.map(competitor => {
    const time =
      showTimes && competitor.status === 'OK' ? competitor.time : null;
    const hasTime = time !== undefined && time !== null;
    return {
      id: competitor.id,
      rank: formatResultListRank(competitor.position, resultListMode),
      name: `${competitor.lastname} ${competitor.firstname}`.trim(),
      club: competitor.organisation ?? '',
      start:
        showTimes && competitor.startTime
          ? formatTimeToHms(competitor.startTime)
          : '',
      result: hasTime
        ? formatSecondsToTime(time)
        : t(`Favorites.Status.${competitor.status}`, {
            defaultValue: competitor.status,
          }),
      loss:
        showTimeLoss && hasTime && competitor.loss && competitor.loss > 0
          ? `+${formatSecondsToTime(competitor.loss)}`
          : '',
      muted: showTimes ? !hasTime : competitor.status !== 'OK',
    };
  });

  return (
    <div className="flex flex-col gap-3">
      <CategoryPrintReport
        t={t}
        event={event}
        classInfo={classInfo}
        className={categoryName}
        rows={printRows}
        showTimes={showTimes}
        showTimeLoss={showTimeLoss}
      />
      {header}
      <ResultsViewport error={error} className="overflow-hidden">
        <div className={mobileResultsTableClassName}>
          <Table
            data-results-table="category"
            data-single-radio={showTimes && radioCodes.length === 1}
            data-radio-count={showTimes ? radioCodes.length : 0}
            style={
              {
                '--radio-count': showTimes ? radioCodes.length : 0,
              } as React.CSSProperties
            }
          >
            <TableHeader>
              <TableRow className="border-b-0 bg-surface hover:bg-surface">
                <TableHead className={headCellClassName}>#</TableHead>
                <TableHead className={headCellClassName}>
                  {t('Pages.Event.Splits.Competitor')}
                </TableHead>
                <TableHead
                  className={cn(headCellClassName, 'hidden lg:table-cell')}
                >
                  {t('Pages.Event.Results.Relay.Club')}
                </TableHead>
                <TableHead
                  className={cn(headCellClassName, 'hidden 2xl:table-cell')}
                >
                  {t('Pages.Event.Results.Columns.Bib')}
                </TableHead>
                <TableHead
                  className={cn(headCellClassName, 'hidden xl:table-cell')}
                >
                  {t('Pages.Event.Results.Columns.Card')}
                </TableHead>
                <TableHead
                  className={cn(headCellClassName, 'hidden md:table-cell')}
                >
                  {t('Pages.Event.Results.Relay.Start')}
                </TableHead>
                {showTimes &&
                  radioCodes.map(code => (
                    <TableHead
                      key={code}
                      data-col="radio"
                      scope="col"
                      className={cn(headCellClassName, 'text-right')}
                    >
                      {code}
                    </TableHead>
                  ))}
                <TableHead
                  data-col="time"
                  className={cn(headCellClassName, 'text-right')}
                >
                  <span className="sm:hidden">
                    {t('Pages.Event.Splits.Finish')}
                  </span>
                  <span className="hidden sm:inline">
                    {t('Pages.Event.Results.Relay.Time')}
                  </span>
                </TableHead>
                <TableHead
                  data-col="diff"
                  className={cn(headCellClassName, 'text-right')}
                >
                  {t('Pages.Event.Results.Relay.Diff')}
                </TableHead>
                {showRanking && (
                  <TableHead
                    data-col="points"
                    className={cn(
                      headCellClassName,
                      'whitespace-nowrap px-1 text-right sm:px-2 lg:table-cell'
                    )}
                  >
                    {t('Pages.Event.Results.Columns.Points')}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {competitors.map(competitor => {
                const timeState = getCategoryTimeState(competitor);
                const runningRadioCode = getRunningRadioCode(
                  competitor,
                  radioCodes,
                  currentTime
                );
                const lossDisplay =
                  !showTimeLoss || runningRadioCode !== undefined
                    ? null
                    : competitor.loss && competitor.loss > 0
                      ? `+${formatSecondsToTime(competitor.loss)}`
                      : '-';
                const isUpdated = highlightedRows.includes(competitor.id);
                return (
                  <tr
                    key={competitor.id}
                    data-updated={isUpdated || undefined}
                    data-status={competitor.status}
                    {...reactions.rowProps(Number(competitor.id), classId)}
                    className={cn(
                      'group h-11 border-b border-line transition-colors [@media(pointer:coarse)]:select-none [@media(pointer:coarse)]:[-webkit-touch-callout:none]',
                      isUpdated
                        ? 'bg-signal-soft'
                        : 'bg-background hover:bg-surface'
                    )}
                  >
                    <TableCell
                      className="px-2 py-1 text-right text-base font-bold tabular-nums"
                      title={competitor.positionTooltip || ''}
                    >
                      {formatResultListRank(
                        competitor.position,
                        resultListMode
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-1 text-sm font-semibold">
                      <div className="flex flex-col">
                        <ResultCompetitorName
                          competitor={competitor}
                          fullNameOnMobile={roomyMobileNames}
                          containerProps={reactions.nameProps(
                            Number(competitor.id),
                            classId
                          )}
                          trailing={
                            // lg+: the club has its own column, so the summary follows the name.
                            <ReactionSummary
                              competitorId={Number(competitor.id)}
                              classId={classId}
                              className="hidden lg:inline-flex"
                            />
                          }
                        />
                        {/* Below lg the club sits under the name and the summary goes beside it.
                            Hidden (not just empty) at lg+ so it never adds a line to the row. */}
                        <div className="mt-0.5 flex min-w-0 items-center gap-2 empty:hidden lg:hidden">
                          <MobileClubName
                            clubName={competitor.organisation}
                            referenceText={
                              roomyMobileNames ? '' : mobileClubWidthReference
                            }
                            onSelectClub={() =>
                              onSelectClub(competitor.organisationId ?? null)
                            }
                            className="block min-w-0 truncate rounded-sm text-left text-xs font-normal text-muted-foreground hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          />
                          <ReactionSummary
                            competitorId={Number(competitor.id)}
                            classId={classId}
                            className="lg:hidden"
                          />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-2 py-1 text-sm text-ink hidden lg:table-cell">
                      {renderClubButton(
                        competitor.organisation,
                        competitor.organisationId,
                        'hover:underline cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm'
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-1 text-xs tabular-nums text-ink-muted hidden 2xl:table-cell">
                      {competitor.bibNumber}
                    </TableCell>
                    <TableCell className="px-2 py-1 text-xs tabular-nums text-ink-muted hidden xl:table-cell">
                      {competitor.card}
                    </TableCell>
                    <TableCell className="px-2 py-1 text-xs tabular-nums text-ink-muted hidden md:table-cell">
                      {competitor.startTime &&
                        formatTimeToHms(competitor.startTime)}
                      {competitor.lateStart && (
                        <span
                          role="img"
                          aria-label={t('Pages.Event.Results.LateStart')}
                          title={t('Pages.Event.Results.LateStart')}
                          className="ml-1 font-semibold text-warning"
                        >
                          !
                        </span>
                      )}
                    </TableCell>
                    {showTimes &&
                      radioCodes.map(code => {
                        const radioTime = getRadioTime(competitor, code);
                        const radioRank = competitor.radioRankByCode?.get(code);
                        const radioLoss = competitor.radioLossByCode?.get(code);
                        const isFastest =
                          radioTime !== undefined &&
                          radioTime === fastestRadioTimes.get(code);
                        return (
                          <TableCell
                            key={code}
                            data-col="radio"
                            data-fastest={isFastest || undefined}
                            className="px-2 py-1 text-right text-sm tabular-nums"
                          >
                            {runningRadioCode === code ? (
                              <>
                                <span
                                  data-running-time
                                  className={cn(
                                    timeState.className,
                                    'font-semibold text-live'
                                  )}
                                >
                                  {timeState.value}
                                </span>
                                <span className="block truncate text-[0.6875rem] font-normal text-live">
                                  {t('Pages.Event.Results.Running')}
                                </span>
                              </>
                            ) : (
                              radioTime !== undefined && (
                                <div className="leading-tight">
                                  <span
                                    data-radio-time
                                    title={
                                      isFastest
                                        ? t(
                                            'Pages.Event.Results.FastestAtControl'
                                          )
                                        : undefined
                                    }
                                    className={
                                      isFastest
                                        ? 'font-bold text-ink'
                                        : 'font-medium text-ink'
                                    }
                                  >
                                    {formatSecondsToTime(radioTime)}
                                  </span>
                                  {radioRank !== undefined && (
                                    <span
                                      data-radio-rank
                                      className="ml-1 text-xs font-normal text-muted-foreground"
                                    >
                                      ({radioRank})
                                    </span>
                                  )}
                                  <span
                                    data-radio-loss
                                    className="block text-[0.6875rem] font-normal text-muted-foreground md:ml-1 md:inline"
                                  >
                                    {`+${formatSecondsToTime(radioLoss ?? 0)}`}
                                  </span>
                                </div>
                              )
                            )}
                          </TableCell>
                        );
                      })}
                    <TableCell
                      data-col="time"
                      className={cn(
                        'px-2 py-1 text-right text-sm font-bold tabular-nums',
                        timeState.className
                      )}
                    >
                      {!showTimes ||
                      runningRadioCode !==
                        undefined ? null : timeState.hideOnDesktop ? (
                        <>
                          <span className="md:hidden">{timeState.value}</span>
                          <span className="hidden md:inline">&nbsp;</span>
                        </>
                      ) : competitor.status === 'Active' ? (
                        <>
                          <span data-running-time className="text-live">
                            {timeState.value}
                          </span>
                          {!timeState.value.startsWith('-') && (
                            <span className="block truncate text-[0.6875rem] font-normal text-live">
                              {t('Pages.Event.Results.Running')}
                            </span>
                          )}
                        </>
                      ) : (
                        timeState.value
                      )}
                      <span className="single-radio-loss text-[0.6875rem] font-normal text-muted-foreground">
                        {lossDisplay}
                      </span>
                    </TableCell>
                    <TableCell
                      data-col="diff"
                      className="px-2 py-1 text-sm text-right tabular-nums text-ink-muted"
                    >
                      {lossDisplay}
                    </TableCell>
                    {showRanking && (
                      <TableCell className="whitespace-nowrap px-1 py-1 text-right text-xs sm:px-2 lg:table-cell">
                        {competitor.rankingPoints !== undefined &&
                          competitor.rankingPoints !== null && (
                            <Tooltip
                              content={getRankingTooltipContent(competitor)}
                              side="top"
                              align="center"
                            >
                              <span className="inline-flex">
                                <Badge
                                  variant="outline"
                                  data-counts={
                                    competitor.countsTowardsRanking
                                      ? 'true'
                                      : 'false'
                                  }
                                  className={cn(
                                    'cursor-help px-1 py-0 text-xs font-normal leading-tight tabular-nums',
                                    competitor.countsTowardsRanking
                                      ? 'border-success/40 bg-success/10 text-success'
                                      : 'border-error/40 bg-error/10 text-error line-through decoration-1'
                                  )}
                                  title={
                                    competitor.countsTowardsRanking
                                      ? t('Pages.Event.Results.Ranking.Counts')
                                      : t(
                                          'Pages.Event.Results.Ranking.DoesNotCount'
                                        )
                                  }
                                >
                                  {competitor.rankingPoints}
                                </Badge>
                              </span>
                            </Tooltip>
                          )}
                      </TableCell>
                    )}
                  </tr>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </ResultsViewport>
    </div>
  );
};

const headCellClassName =
  'h-9 px-2 text-xs font-medium text-ink-muted whitespace-nowrap';

interface CategoryHeaderProps {
  t: TFunction;
  language: string;
  name: string;
  length?: number | null | undefined;
  climb?: number | null | undefined;
  controls?: number | undefined;
  competitorsCount: number;
  finishedCount: number;
  isLiveEvent: boolean;
  hasError: boolean;
  lastUpdatedAt: number | null;
  currentTime: number;
}

/** Class title, course facts, freshness of the live data and print. */
const CategoryHeader = ({
  t,
  language,
  name,
  length,
  climb,
  controls,
  competitorsCount,
  finishedCount,
  isLiveEvent,
  hasError,
  lastUpdatedAt,
  currentTime,
}: CategoryHeaderProps) => {
  const facts = [
    length && length > 0
      ? `${new Intl.NumberFormat(language, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(length / 1000)} km`
      : null,
    hasDisplayableCourseClimb({ length: length ?? null, climb: climb ?? null })
      ? `${new Intl.NumberFormat(language).format(climb ?? 0)} m`
      : null,
    controls && controls > 0
      ? t('Pages.Event.Results.ControlsCount', { count: controls })
      : null,
    competitorsCount > 0
      ? t('Pages.Event.Results.RunnersCount', { count: competitorsCount })
      : null,
  ].filter((fact): fact is string => Boolean(fact));

  const ago =
    lastUpdatedAt !== null
      ? formatLiveFeedAgo(language, lastUpdatedAt, currentTime)
      : null;

  return (
    <div
      data-results-header
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
    >
      <div className="hidden min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 sm:flex">
        <h2 className="text-2xl font-bold tracking-tight text-ink lg:text-3xl">
          {name}
        </h2>
        {facts.length > 0 && (
          <p className="text-sm text-ink-muted tabular-nums">
            {facts.join(' · ')}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-between gap-3 sm:flex-none sm:justify-end">
        <p
          role="status"
          data-freshness={hasError ? 'offline' : isLiveEvent ? 'live' : 'idle'}
          className={cn(
            'flex min-w-0 items-center gap-1.5 text-xs font-medium tabular-nums',
            hasError ? 'text-offline' : 'text-ink-muted'
          )}
        >
          {hasError ? (
            <WifiOff aria-hidden="true" className="size-3.5 shrink-0" />
          ) : isLiveEvent ? (
            <Radio aria-hidden="true" className="size-3.5 shrink-0 text-live" />
          ) : (
            <RefreshCw aria-hidden="true" className="size-3.5 shrink-0" />
          )}
          <span className="truncate">
            {hasError
              ? t('Pages.Event.Results.Reconnecting')
              : ago === null
                ? null
                : isLiveEvent
                  ? t('Pages.Event.Results.LiveUpdated', { ago })
                  : t('Pages.Event.Results.Updated', { ago })}
            {competitorsCount > 0 && (
              <span className="sm:hidden">
                {' · '}
                {t('Pages.Event.Results.FinishedOf', {
                  finished: finishedCount,
                  total: competitorsCount,
                })}
              </span>
            )}
          </span>
        </p>
        <Button
          variant="outline"
          size="sm"
          className="no-print hidden h-9 gap-1.5 px-4 sm:inline-flex"
          onClick={() => window.print()}
        >
          <Printer aria-hidden="true" className="size-4" />
          {t('Pages.Event.Results.Print')}
        </Button>
      </div>
    </div>
  );
};

// Club Results Component
interface ClubResultsViewProps {
  t: TFunction;
  eventId: string;
  /** From `event.relay`, which the server derives from the event discipline. */
  isRelay: boolean;
  selectedClubId: number | null;
  setSelectedClubId: (clubId: number | null) => void;
  organisationsData: OrganisationsResponse | undefined;
  organisationsLoading: boolean;
  organisationsError?: unknown;
  onSelectClass: (className: string) => void;
}

const ClubResultsView = ({
  t,
  eventId,
  isRelay,
  selectedClubId,
  setSelectedClubId,
  organisationsData,
  organisationsLoading,
  organisationsError,
  onSelectClass,
}: ClubResultsViewProps) => {
  // Fetch competitors for selected club with polling
  const {
    data: incomingCompetitorsData,
    loading: competitorsLoading,
    error: competitorsError,
  } = useQuery<CompetitorsByOrganisationResponse>(COMPETITORS_BY_ORGANISATION, {
    variables: {
      eventId,
      organisationId: selectedClubId ?? 0,
      isRelay,
    },
    pollInterval: 15000,
    notifyOnNetworkStatusChange: false,
    skip: !selectedClubId,
  });

  const competitorsData = useRetainedResultData(
    selectedClubId ?? undefined,
    incomingCompetitorsData
  );

  // Auto-select first organization if none selected
  useEffect(() => {
    const firstOrg = organisationsData?.organisationNames?.[0];
    if (firstOrg && !selectedClubId) {
      setSelectedClubId(firstOrg.id);
    }
  }, [organisationsData, selectedClubId, setSelectedClubId]);

  type CompetitorClassInfo = {
    id?: string | number | null;
    name?: string | null;
    resultListMode?: string | null;
    competitors?: Array<{
      id?: string | number;
      status?: string | null;
      time?: number | null;
    }>;
  };

  type CompetitorWithClass = {
    id?: string | number;
    firstname?: string;
    lastname?: string;
    organisation?: string;
    organisationId?: number | null;
    competitorId?: number;
    status?: string | null;
    time?: number | null;
    startTime?: string | null;
    class?: CompetitorClassInfo | null;
  };

  const getCompetitorClassName = (competitor?: CompetitorWithClass | null) =>
    competitor?.class?.name ?? 'ZZZ';

  const getCompetitorClassId = (competitor?: CompetitorWithClass | null) =>
    competitor?.class?.id ?? undefined;

  const getCompetitorResultListMode = (
    competitor?: CompetitorWithClass | null
  ) => competitor?.class?.resultListMode ?? null;

  /**
   * Multi-leg disciplines: the club's teams rendered with the same
   * `RelayOverallView` the category tab uses, so a team keeps its class-wide
   * standing, name and per-leg breakdown here. The class-wide input comes from
   * the `class.competitors` selection of this query (relay-only, see
   * `$isRelay`), which is what the ranking needs — a club-scoped list alone
   * cannot place a team against the rest of its class.
   */
  const buildClubRelaySections = (clubId: number): ClubRelaySection[] => {
    const clubCompetitors = (
      competitorsData?.competitorsByOrganisation ?? []
    ).filter(comp => comp.organisationId === clubId) as Array<
      Competitor & { class?: CompetitorClassInfo | null }
    >;

    const byClass = new Map<
      string,
      {
        className: string;
        teamIds: Set<number>;
        classCompetitors: Competitor[];
      }
    >();

    for (const comp of clubCompetitors) {
      if (comp.teamId == null || !comp.class?.name) continue;
      const key = String(comp.class.id ?? comp.class.name);
      let entry = byClass.get(key);
      if (!entry) {
        entry = {
          className: comp.class.name,
          teamIds: new Set(),
          // Same rows the category tab feeds to computeRelayOverall, just reached
          // through the class relation instead of the class subscription.
          classCompetitors: (comp.class.competitors ??
            []) as unknown as Competitor[],
        };
        byClass.set(key, entry);
      }
      entry.teamIds.add(comp.teamId);
    }

    return [...byClass.values()]
      .map(({ className, teamIds, classCompetitors }) => {
        const maxLeg = classCompetitors.reduce(
          (max, comp) => Math.max(max, comp.leg ?? 0),
          0
        );
        return {
          className,
          teams: computeRelayOverall(classCompetitors, maxLeg).filter(team =>
            teamIds.has(team.teamId)
          ),
        };
      })
      .filter(section => section.teams.length > 0)
      .sort((a, b) => a.className.localeCompare(b.className));
  };

  // Function to calculate position and loss in category
  const calculatePositionAndLoss = (competitor: CompetitorWithClass) => {
    // Relays are not ranked per competitor here — the relay overall table above
    // carries the team standing instead.
    if (isRelay) {
      return { position: '', loss: undefined };
    }

    const classCompetitors = competitor.class?.competitors || [];

    // For non-OK status competitors, return appropriate position emoji
    if (competitor.status !== 'OK') {
      return {
        position: getResultStatusDisplay(competitor.status).emoji,
        loss: undefined,
      };
    }

    // Only competitors with valid time and OK status count for position calculation
    const validCompetitors = classCompetitors.filter(
      (
        comp
      ): comp is {
        id?: string | number;
        status?: string | null;
        time: number;
      } => comp.status === 'OK' && comp.time !== null && comp.time !== undefined
    );

    if (validCompetitors.length === 0 || competitor.id == null) {
      return { position: '❓', loss: undefined };
    }

    const { rankById, bestTime } = rankByTime(
      validCompetitors.map(comp => ({ id: String(comp.id), time: comp.time }))
    );

    const position = rankById.get(String(competitor.id)) ?? '❓';
    const loss = computeLoss(competitor.time ?? undefined, bestTime);

    return { position, loss };
  };

  // Process and group competitors by club and class
  const processClubResults = (): ProcessedClubResult[] => {
    if (
      !organisationsData?.organisationNames ||
      organisationsData.organisationNames.length === 0
    )
      return [];

    return organisationsData.organisationNames
      .map(org => {
        // Get all competitors for this organization
        const orgCompetitors =
          competitorsData?.competitorsByOrganisation?.filter(
            comp => comp.organisationId === org.id
          ) || [];

        // Process each competitor with position and loss calculation
        const processedCompetitors = orgCompetitors
          .map(comp => {
            const { position, loss } = calculatePositionAndLoss(comp);
            return {
              competitor: comp,
              calculatedPosition: position,
              calculatedLoss: loss,
            };
          })
          // REMOVED FILTER - show all competitors regardless of status
          .sort((a, b) => {
            const classA = getCompetitorClassName(
              a.competitor as CompetitorWithClass
            );
            const classB = getCompetitorClassName(
              b.competitor as CompetitorWithClass
            );

            if (classA !== classB) {
              return classA.localeCompare(classB);
            }

            // Unordered modes: keep the status-priority grouping, but sort
            // alphabetically within each status group instead of by time.
            if (
              isUnorderedResultListMode(
                getCompetitorResultListMode(a.competitor as CompetitorWithClass)
              )
            ) {
              return compareByStatusPriorityThenName(
                a.competitor as Competitor,
                b.competitor as Competitor
              );
            }

            // Sort by status priority first
            const statusA = getResultStatusPriority(a.competitor.status);
            const statusB = getResultStatusPriority(b.competitor.status);

            if (statusA !== statusB) {
              return statusA - statusB;
            }

            // Same status - sort by position or time
            if (a.competitor.status === 'OK' && b.competitor.status === 'OK') {
              const posA =
                typeof a.calculatedPosition === 'number'
                  ? a.calculatedPosition
                  : 999;
              const posB =
                typeof b.calculatedPosition === 'number'
                  ? b.calculatedPosition
                  : 999;
              return posA - posB;
            }

            // For non-OK status, sort by start time
            return (
              new Date(a.competitor.startTime || 0).getTime() -
              new Date(b.competitor.startTime || 0).getTime()
            );
          });

        return {
          clubId: org.id,
          club: org.name,
          countryCode: org.countryCode || '',
          country: org.country || '',
          runners: processedCompetitors.map(item => {
            const comp = item.competitor;
            return {
              id: String(comp.id),
              firstname: comp.firstname,
              lastname: comp.lastname,
              class:
                getCompetitorClassName(comp as CompetitorWithClass) || 'N/A',
              time: comp.time ? formatSecondsToTime(comp.time) : '-',
              status: comp.status,
              position: item.calculatedPosition,
              leg: comp.leg ?? undefined,
              startTime: comp.startTime || undefined,
              loss: item.calculatedLoss || undefined,
              classId: (() => {
                const classId = getCompetitorClassId(
                  comp as CompetitorWithClass
                );
                return classId != null ? String(classId) : undefined;
              })(),
              resultListMode: getCompetitorResultListMode(
                comp as CompetitorWithClass
              ),
            };
          }),
        };
      })
      .filter(clubResult => clubResult.runners.length > 0)
      .sort((a, b) => {
        // Sort clubs by best placement of their competitor in any category
        // Only consider OK status competitors for club ranking
        const aOkCompetitors = a.runners.filter(r => r.status === 'OK');
        const bOkCompetitors = b.runners.filter(r => r.status === 'OK');

        const aBestPosition =
          aOkCompetitors.length > 0
            ? Math.min(
                ...aOkCompetitors.map(r => {
                  const pos = r.position;
                  return typeof pos === 'number' ? pos : 999;
                })
              )
            : Infinity;
        const bBestPosition =
          bOkCompetitors.length > 0
            ? Math.min(
                ...bOkCompetitors.map(r => {
                  const pos = r.position;
                  return typeof pos === 'number' ? pos : 999;
                })
              )
            : Infinity;
        return aBestPosition - bBestPosition;
      });
  };

  // Group runners by class for display - using reduce for safer approach
  const groupRunnersByClass = (runners: ClubRunner[]) => {
    if (runners.length === 0) {
      return [];
    }

    return runners.reduce<{ className: string; runners: ClubRunner[] }[]>(
      (groups, runner) => {
        const lastGroup = groups[groups.length - 1];

        if (lastGroup && lastGroup.className === runner.class) {
          lastGroup.runners.push(runner);
        } else {
          groups.push({
            className: runner.class,
            runners: [runner],
          });
        }

        return groups;
      },
      []
    );
  };

  // Format start time for display
  const formatStartTime = (startTime?: string) => {
    if (!startTime) return '-';
    return formatTimeToHms(startTime);
  };

  // Get status text color
  const getStatusColor = (status: string) => {
    if (status === 'OK') return 'text-success';
    if (status === 'Active') return 'text-live';
    if (status === 'Finished') return 'text-warning';
    if (status === 'MissingPunch') return 'text-error';
    if (status === 'Disqualified') return 'text-error';
    if (status === 'DidNotFinish') return 'text-error';
    if (status === 'OverTime') return 'text-warning';
    return 'text-ink-muted';
  };

  const clubResults = processClubResults();

  if (organisationsLoading && !organisationsData?.organisationNames) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin mr-2" />
        <span>{t('Pages.Event.Results.LoadingClubs')}</span>
      </div>
    );
  }

  if (!organisationsData?.organisationNames) {
    return (
      <Alert
        severity="info"
        variant="outlined"
        title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
      >
        {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
          view: t('Pages.Event.Alert.ViewClub'),
        })}
      </Alert>
    );
  }

  return (
    <ResultsViewport error={competitorsError ?? organisationsError}>
      <div data-result-scroll className="space-y-4">
        {competitorsLoading && clubResults.length === 0 && (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin mr-2" />
            <span>{t('Pages.Event.Results.LoadingClubResults')}</span>
          </div>
        )}

        {competitorsError && clubResults.length === 0 && (
          <div className="text-center py-8 text-destructive">
            {t('Pages.Event.Results.ErrorLoadingClubResults', {
              message: competitorsError.message,
            })}
          </div>
        )}

        {/* Club Results */}
        {clubResults.map(clubResult => {
          // Relays fall back to the flat runner table while no team standing can be
          // built yet (no team data in the feed at all).
          const relaySections = isRelay
            ? buildClubRelaySections(clubResult.clubId)
            : [];

          return (
            <div key={clubResult.club} className="space-y-3">
              <div className="flex items-center gap-3 px-2">
                {clubResult.countryCode && (
                  <CountryFlag
                    countryCode={clubResult.countryCode}
                    className="w-8 h-6 shrink-0"
                  />
                )}
                <h3 className="text-xl font-bold tracking-tight truncate">
                  {clubResult.club}
                </h3>
                {clubResult.countryCode && clubResult.country && (
                  <Badge
                    variant="outline"
                    className="hidden sm:inline-flex text-xs shrink-0"
                  >
                    {clubResult.country}
                  </Badge>
                )}
                <Badge
                  variant="secondary"
                  className="hidden sm:inline-flex text-xs shrink-0 tabular-nums"
                >
                  {t('Pages.Event.Results.RunnersCount', {
                    count: clubResult.runners.length,
                  })}
                </Badge>
              </div>

              {relaySections.map(section => (
                <div key={section.className} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => onSelectClass(section.className)}
                    className="inline-flex cursor-pointer rounded-sm px-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    title={section.className}
                  >
                    <Badge
                      variant="secondary"
                      className="text-xs hover:bg-secondary/80"
                    >
                      {section.className}
                    </Badge>
                  </button>
                  <RelayOverallView teams={section.teams} t={t} />
                </div>
              ))}

              {relaySections.length === 0 && (
                <div className="border border-border rounded-lg overflow-hidden">
                  <div className={mobileResultsTableClassName}>
                    <Table data-results-table="club">
                      <TableHeader>
                        <TableRow className="bg-surface hover:bg-surface">
                          {!isRelay && (
                            <TableHead
                              className={cn(headCellClassName, 'w-12')}
                            >
                              #
                            </TableHead>
                          )}
                          <TableHead className={headCellClassName}>
                            {t('Pages.Event.Results.Relay.Name')}
                          </TableHead>
                          <TableHead className={cn(headCellClassName, 'w-20')}>
                            {t('Pages.Event.Live.Columns.Class')}
                          </TableHead>
                          <TableHead
                            className={cn(
                              headCellClassName,
                              'w-20 hidden md:table-cell'
                            )}
                          >
                            {t('Pages.Event.Results.Relay.Start')}
                          </TableHead>
                          <TableHead
                            className={cn(headCellClassName, 'text-right w-24')}
                          >
                            {t('Pages.Event.Results.Relay.Time')}
                          </TableHead>
                          {!isRelay && (
                            <TableHead
                              className={cn(
                                headCellClassName,
                                'text-right w-20'
                              )}
                            >
                              {t('Pages.Event.Results.Relay.Diff')}
                            </TableHead>
                          )}
                          <TableHead className={cn(headCellClassName, 'w-20')}>
                            {t('Pages.Event.Live.Columns.Status')}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {groupRunnersByClass(clubResult.runners).map(
                          (classGroup, groupIndex) => (
                            <React.Fragment key={classGroup.className}>
                              {classGroup.runners.map((runner, index) => (
                                <TableRow
                                  key={runner.id}
                                  data-status={runner.status}
                                  className={`h-10 border-b border-line bg-background hover:bg-surface ${runner.status !== 'OK' ? 'text-ink-muted' : ''} ${
                                    groupIndex > 0 && index === 0
                                      ? '[&>td]:border-t [&>td]:border-line-strong'
                                      : ''
                                  }`}
                                >
                                  {!isRelay && (
                                    <TableCell className="px-2 py-1 text-sm font-bold">
                                      {formatResultListRank(
                                        runner.position,
                                        runner.resultListMode
                                      )}
                                    </TableCell>
                                  )}
                                  <TableCell className="px-2 py-1 text-sm font-medium">
                                    <ResultCompetitorName
                                      competitor={runner}
                                      raceReport={!isRelay}
                                    />
                                  </TableCell>
                                  <TableCell className="px-2 py-1">
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onSelectClass(runner.class)
                                        }
                                        className="inline-flex cursor-pointer rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                        title={runner.class}
                                      >
                                        <Badge
                                          variant="secondary"
                                          className="text-xs hover:bg-secondary/80"
                                        >
                                          {runner.class}
                                        </Badge>
                                      </button>
                                      {runner.leg != null && (
                                        <span className="whitespace-nowrap text-xs text-muted-foreground">
                                          {t('Pages.Event.Live.Leg', {
                                            leg: runner.leg,
                                          })}
                                        </span>
                                      )}
                                    </div>
                                  </TableCell>
                                  <TableCell className="px-2 py-1 text-xs tabular-nums hidden md:table-cell">
                                    {formatStartTime(runner.startTime)}
                                  </TableCell>
                                  <TableCell className="px-2 py-1 text-sm text-right tabular-nums font-bold">
                                    {shouldDisplayResultTimes(
                                      runner.resultListMode
                                    )
                                      ? runner.time
                                      : null}
                                  </TableCell>
                                  {!isRelay && (
                                    <TableCell className="px-2 py-1 text-sm text-right tabular-nums">
                                      {!shouldDisplayResultTimeLoss(
                                        runner.resultListMode
                                      )
                                        ? null
                                        : runner.loss && runner.loss > 0
                                          ? `+${formatSecondsToTime(runner.loss)}`
                                          : runner.loss === 0
                                            ? '-'
                                            : ''}
                                    </TableCell>
                                  )}
                                  <TableCell className="px-2 py-1">
                                    <span
                                      className={`text-xs font-medium ${getStatusColor(runner.status)}`}
                                    >
                                      {getResultStatusLabel(runner.status)}
                                    </span>
                                  </TableCell>
                                </TableRow>
                              ))}
                            </React.Fragment>
                          )
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {clubResults.length === 0 && !competitorsLoading && (
          <Alert
            severity="info"
            variant="outlined"
            title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
          >
            {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
              view: t('Pages.Event.Alert.ViewClub'),
            })}
          </Alert>
        )}
      </div>
    </ResultsViewport>
  );
};

// ─── Relay overview ──────────────────────────────────────────────────────────

interface TeamLegResult {
  legNumber: number;
  runner: Competitor;
  legTime?: number;
  legRank?: number;
  legLoss?: number;
  cumulativeTime?: number;
  cumulativeRank?: number;
  cumulativeLoss?: number;
  positionChange?: number;
}

interface TeamResult {
  teamId: number;
  teamName: string;
  club: string;
  finalRank?: number;
  totalTime?: number;
  timeDiff?: number;
  legs: TeamLegResult[];
}

const computeRelayOverall = (
  allCompetitors: Competitor[],
  maxLeg: number
): TeamResult[] => {
  if (maxLeg === 0 || allCompetitors.length === 0) return [];

  const teamMap = new Map<number, Competitor[]>();
  for (const c of allCompetitors) {
    if (c.teamId == null) continue;
    if (!teamMap.has(c.teamId)) teamMap.set(c.teamId, []);
    teamMap.get(c.teamId)!.push(c);
  }
  if (teamMap.size === 0) return [];

  const legRankings = new Map<number, TimeRanking>();
  for (let leg = 1; leg <= maxLeg; leg++) {
    const legRunners: TimedEntry[] = allCompetitors
      .filter(
        c => c.leg === leg && c.status === 'OK' && hasValidRaceTime(c.time)
      )
      .map(c => ({ id: c.id, time: c.time as number }));
    legRankings.set(leg, rankByTime(legRunners));
  }

  const {
    cumulativeTimeByTeam: teamCumulByLeg,
    rankingByLeg: cumulRankings,
    brokenTeamIds,
  } = computeRelayCumulativeStandings(allCompetitors, maxLeg);

  const results: TeamResult[] = [];
  for (const [teamId, runners] of teamMap) {
    const byLeg = new Map<number, Competitor>();
    for (const r of runners) {
      if (r.leg != null) byLeg.set(r.leg, r);
    }
    const cumul = teamCumulByLeg.get(teamId) ?? new Map<number, number>();
    const totalTime = cumul.get(maxLeg);
    const finalCumulRanking = cumulRankings.get(maxLeg);
    const finalRank = finalCumulRanking?.rankById.get(String(teamId));
    const timeDiff = computeLoss(totalTime, finalCumulRanking?.bestTime);

    const sortedRunners = [...byLeg.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, r]) => r);
    const firstRunner = sortedRunners[0] ?? runners[0]!;
    const teamName = firstRunner.team?.name ?? String(teamId);
    const club = firstRunner.organisation ?? '';

    const isTeamBroken = brokenTeamIds.has(teamId);

    const legs: TeamLegResult[] = [];
    for (let leg = 1; leg <= maxLeg; leg++) {
      const runner = byLeg.get(leg);
      if (!runner) continue;
      const legTime =
        runner.status === 'OK' ? (runner.time ?? undefined) : undefined;
      const legRanking = legRankings.get(leg);
      const legRank = legRanking?.rankById.get(runner.id);
      const legLoss = computeLoss(legTime, legRanking?.bestTime, {
        rank: legRank,
        secondBestTime: legRanking?.secondBestTime,
      });

      const cumulTime = cumul.get(leg);
      const cumulRanking = cumulRankings.get(leg);
      const cumulRank = cumulRanking?.rankById.get(String(teamId));
      const prevCumulRank =
        leg > 1
          ? cumulRankings.get(leg - 1)?.rankById.get(String(teamId))
          : undefined;
      const positionChange =
        cumulRank != null && prevCumulRank != null
          ? cumulRank - prevCumulRank
          : undefined;
      const cumulativeLoss = computeLoss(cumulTime, cumulRanking?.bestTime, {
        rank: cumulRank,
        secondBestTime: cumulRanking?.secondBestTime,
      });

      const legResult: TeamLegResult = { legNumber: leg, runner };
      if (legTime !== undefined) legResult.legTime = legTime;
      if (cumulTime !== undefined) legResult.cumulativeTime = cumulTime;
      // A leg's own placement is independent of the team's eventual fate — a
      // runner from a team disqualified on another leg can still have run
      // the fastest leg, so legRank/legLoss are never suppressed. Only the
      // team-level standing built by chaining legs together (cumulative rank/
      // loss/position-change) is void once the team is broken.
      if (legRank !== undefined) legResult.legRank = legRank;
      if (legLoss !== undefined) legResult.legLoss = legLoss;
      if (!isTeamBroken) {
        if (cumulRank !== undefined) legResult.cumulativeRank = cumulRank;
        if (positionChange !== undefined)
          legResult.positionChange = positionChange;
        if (cumulativeLoss !== undefined)
          legResult.cumulativeLoss = cumulativeLoss;
      }
      legs.push(legResult);
    }

    const teamResult: TeamResult = { teamId, teamName, club, legs };
    if (finalRank !== undefined) teamResult.finalRank = finalRank;
    if (totalTime !== undefined) teamResult.totalTime = totalTime;
    if (timeDiff !== undefined) teamResult.timeDiff = timeDiff;
    results.push(teamResult);
  }

  results.sort((a, b) => {
    if (a.finalRank != null && b.finalRank != null)
      return a.finalRank - b.finalRank;
    if (a.finalRank != null) return -1;
    if (b.finalRank != null) return 1;
    return (
      b.legs.filter(l => l.cumulativeTime != null).length -
      a.legs.filter(l => l.cumulativeTime != null).length
    );
  });

  return results;
};

const bestLegTimeClassName = 'rounded-sm bg-success/10 px-1 text-success';

const PositionChange: React.FC<{ change: number }> = ({ change }) => {
  if (change === 0) {
    return (
      <span className="text-muted-foreground text-[10px] font-bold leading-none">
        —
      </span>
    );
  }
  if (change < 0) {
    return (
      <span className="text-success text-[10px] font-bold leading-none">
        ▲{Math.abs(change)}
      </span>
    );
  }
  return (
    <span className="text-error text-[10px] font-bold leading-none">
      ▼{change}
    </span>
  );
};

const RelayOverallView: React.FC<{ teams: TeamResult[]; t: TFunction }> = ({
  teams,
  t,
}) => {
  if (teams.length === 0) return null;

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <div className={mobileResultsTableClassName}>
        <Table data-results-table="relay">
          <TableHeader>
            <TableRow className="bg-surface hover:bg-surface">
              <TableHead className={headCellClassName}>#</TableHead>
              <TableHead className={headCellClassName}>
                {t('Pages.Event.Results.Relay.Name')}
              </TableHead>
              <TableHead className="h-8 px-2 text-xs hidden lg:table-cell">
                {t('Pages.Event.Results.Relay.Club')}
              </TableHead>
              <TableHead className="h-8 px-2 text-right text-xs">
                {t('Pages.Event.Results.Relay.LegHeader')}
              </TableHead>
              <TableHead className="h-8 px-2 text-right text-xs hidden sm:table-cell">
                {t('Pages.Event.Results.Relay.LegLoss')}
              </TableHead>
              <TableHead className="h-8 px-2 text-right text-xs">
                {t('Pages.Event.Results.Relay.Time')}
              </TableHead>
              <TableHead className="h-8 px-2 text-right text-xs">
                {t('Pages.Event.Results.Relay.Diff')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.map(team => (
              <React.Fragment key={team.teamId}>
                <TableRow className="border-t border-line-strong bg-surface">
                  <TableCell className="px-2 py-1.5 text-sm font-bold">
                    {team.finalRank != null ? `${team.finalRank}.` : '–'}
                  </TableCell>
                  <TableCell className="px-2 py-1.5 text-sm font-bold">
                    {team.teamName}
                  </TableCell>
                  <TableCell className="px-2 py-1.5 text-xs text-muted-foreground hidden lg:table-cell">
                    {team.club}
                  </TableCell>
                  <TableCell />
                  <TableCell className="hidden sm:table-cell" />
                  <TableCell className="px-2 py-1.5 text-right tabular-nums text-sm font-bold">
                    {team.totalTime != null
                      ? formatSecondsToTime(team.totalTime)
                      : '–'}
                  </TableCell>
                  <TableCell className="px-2 py-1.5 text-right tabular-nums text-sm text-muted-foreground">
                    {team.timeDiff != null && team.timeDiff > 0
                      ? `+${formatSecondsToTime(team.timeDiff)}`
                      : ''}
                  </TableCell>
                </TableRow>
                {team.legs.map(leg => (
                  <TableRow
                    key={leg.legNumber}
                    className="border-b border-line bg-background"
                  >
                    <TableCell />
                    <TableCell className="px-2 py-0.5 text-xs">
                      <ResultCompetitorName
                        competitor={leg.runner}
                        raceReport={false}
                      />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell" />
                    <TableCell className="px-2 py-0.5 text-right tabular-nums text-xs">
                      {leg.legTime != null ? (
                        <>
                          <span
                            className={
                              leg.legRank === 1 ? bestLegTimeClassName : ''
                            }
                          >
                            {formatSecondsToTime(leg.legTime)}
                          </span>
                          {leg.legRank != null && (
                            <span className="text-muted-foreground ml-1">
                              ({leg.legRank}.)
                            </span>
                          )}
                        </>
                      ) : (
                        <span
                          className="text-muted-foreground cursor-help"
                          title={
                            getResultStatusDisplay(leg.runner.status).tooltip
                          }
                        >
                          {getResultStatusDisplay(leg.runner.status).emoji}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-0.5 text-right tabular-nums text-xs text-muted-foreground hidden sm:table-cell">
                      {formatSignedLoss(leg.legLoss)}
                    </TableCell>
                    <TableCell className="px-2 py-0.5 text-right tabular-nums text-xs">
                      {leg.cumulativeTime != null ? (
                        <span className="inline-flex items-center justify-end gap-1">
                          {leg.positionChange != null &&
                            leg.positionChange !== 0 && (
                              <PositionChange change={leg.positionChange} />
                            )}
                          {formatSecondsToTime(leg.cumulativeTime)}
                          {leg.cumulativeRank != null && (
                            <span className="text-muted-foreground">
                              ({leg.cumulativeRank}.)
                            </span>
                          )}
                        </span>
                      ) : (
                        '–'
                      )}
                    </TableCell>
                    <TableCell className="px-2 py-0.5 text-right tabular-nums text-xs text-muted-foreground">
                      {formatSignedLoss(leg.cumulativeLoss)}
                    </TableCell>
                  </TableRow>
                ))}
              </React.Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
};

// Relay Results Component
interface RelayLegCompetitor extends Competitor {
  cumulativeTime?: number;
  position?: number | string;
  positionTooltip?: string;
  loss?: number;
  isBestLegTime?: boolean;
}

const processRelayLegCompetitors = (
  legCompetitors: Competitor[],
  selectedLeg: number,
  teamTimeMap: Map<number, Map<number, number>>
): RelayLegCompetitor[] => {
  const getCumulativeTime = (c: Competitor): number | undefined => {
    if (selectedLeg === 1) return hasValidRaceTime(c.time) ? c.time : undefined;
    if (c.teamId == null || c.leg == null)
      return hasValidRaceTime(c.time) ? c.time : undefined;
    const legMap = teamTimeMap.get(c.teamId);
    if (!legMap) return undefined;
    let total = 0;
    for (let l = 1; l <= c.leg; l++) {
      const t = legMap.get(l);
      if (t == null) return undefined;
      total += t;
    }
    return total;
  };

  type WithCumulative = Competitor & { cumulativeTime?: number };

  const withCumulative: WithCumulative[] = legCompetitors.map(c => {
    const entry: WithCumulative = { ...c };
    const ct = getCumulativeTime(c);
    if (ct !== undefined) entry.cumulativeTime = ct;
    return entry;
  });

  withCumulative.sort((a, b) => {
    if (a.status === 'OK' && b.status === 'OK') {
      return (a.cumulativeTime ?? Infinity) - (b.cumulativeTime ?? Infinity);
    }
    if (a.status === 'OK') return -1;
    if (b.status === 'OK') return 1;
    const pa = getResultStatusPriority(a.status);
    const pb = getResultStatusPriority(b.status);
    if (pa !== pb) return pa - pb;
    const sa = a.startTime ? new Date(a.startTime).getTime() : Infinity;
    const sb = b.startTime ? new Date(b.startTime).getTime() : Infinity;
    return sa - sb;
  });

  // Only runners with a genuine cumulative time can be ranked or crowned the
  // leg's leader — a zero/missing time earlier in the chain (this team's own
  // broken leg) leaves cumulativeTime undefined, same treatment as DSQ/DNF.
  const rankableCompetitors = withCumulative.filter(
    c => c.status === 'OK' && c.cumulativeTime != null
  );
  const {
    rankById,
    bestTime: leaderTime,
    secondBestTime: secondTime,
  } = rankByTime(
    rankableCompetitors.map(c => ({
      id: c.id,
      time: c.cumulativeTime as number,
    }))
  );

  const validLegTimes: TimedEntry[] = withCumulative
    .filter(c => c.status === 'OK' && hasValidRaceTime(c.time))
    .map(c => ({ id: c.id, time: c.time as number }));
  const bestLegTime = rankByTime(validLegTimes).bestTime;

  return withCumulative.map(c => {
    const pos = rankById.get(c.id);
    const isBestLegTime =
      c.status === 'OK' && bestLegTime != null && c.time === bestLegTime;
    if (pos !== undefined) {
      const loss = computeLoss(c.cumulativeTime, leaderTime, {
        rank: pos,
        secondBestTime: secondTime,
      });
      const result: RelayLegCompetitor = { ...c, position: pos, isBestLegTime };
      if (loss !== undefined) result.loss = loss;
      return result;
    }
    // Status OK but not rankable (this team's chain is already broken by an
    // earlier disqualified/missing leg) — keep raw times, drop the standing.
    if (c.status === 'OK') {
      return { ...c, isBestLegTime } as RelayLegCompetitor;
    }
    const display = getResultStatusDisplay(c.status);
    return {
      ...c,
      position: display.emoji,
      positionTooltip: display.tooltip,
    } as RelayLegCompetitor;
  });
};

const hasRelayResultSignal = (competitor: Competitor): boolean =>
  competitor.time != null ||
  competitor.finishTime != null ||
  competitor.status === 'Active';

interface RelayResultsViewProps {
  t: TFunction;
  event: Event;
  selectedClass: string;
  setSelectedClass: (cls: string) => void;
}

const RelayResultsView = ({
  t,
  event,
  selectedClass,
  setSelectedClass,
}: RelayResultsViewProps) => {
  const [selectedTab, setSelectedTab] = useState<'overall' | number>('overall');
  const [currentTime, setCurrentTime] = useState<number>(Date.now());
  const [autoFollowEnabled, setAutoFollowEnabled] = useState(false);
  const previousClassIdRef = useRef<number | undefined>(undefined);
  const navigate = useNavigate();

  const currentClass = event.classes?.find(cls => cls.name === selectedClass);
  const selectedClassId = currentClass?.id;

  const { loading, error, data } =
    useSubscription<CompetitorsByClassUpdatedResponse>(
      COMPETITORS_BY_CLASS_UPDATED,
      { variables: { classId: selectedClassId }, skip: !selectedClassId }
    );

  useEffect(() => {
    if (previousClassIdRef.current === selectedClassId) return;
    previousClassIdRef.current = selectedClassId;
    setSelectedTab('overall');
  }, [selectedClassId]);

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentTime(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const retainedData = useRetainedResultData(selectedClassId, data);
  const allCompetitors = retainedData?.competitorsByClassUpdated ?? [];

  const maxLeg = useMemo(
    () => allCompetitors.reduce((max, c) => Math.max(max, c.leg ?? 0), 0),
    [allCompetitors]
  );

  const legs = useMemo(
    () => (maxLeg > 0 ? Array.from({ length: maxLeg }, (_, i) => i + 1) : []),
    [maxLeg]
  );

  const teamResults = useMemo(
    () => computeRelayOverall(allCompetitors, maxLeg),
    [allCompetitors, maxLeg]
  );

  const teamTimeMap = useMemo(() => {
    const map = new Map<number, Map<number, number>>();
    for (const c of allCompetitors) {
      if (
        c.teamId != null &&
        c.leg != null &&
        c.status === 'OK' &&
        hasValidRaceTime(c.time)
      ) {
        if (!map.has(c.teamId)) map.set(c.teamId, new Map());
        map.get(c.teamId)!.set(c.leg, c.time);
      }
    }
    return map;
  }, [allCompetitors]);

  const selectedLeg = typeof selectedTab === 'number' ? selectedTab : null;

  const processedLegCompetitors = useMemo(() => {
    if (selectedLeg == null) return [];
    const legComps = allCompetitors.filter(c => c.leg === selectedLeg);
    return processRelayLegCompetitors(legComps, selectedLeg, teamTimeMap);
  }, [allCompetitors, selectedLeg, teamTimeMap]);

  const mobileClubWidthReference = useMemo(
    () =>
      processedLegCompetitors.reduce((longest, competitor) => {
        const name = getMobileCompetitorName(competitor);
        return name.length > longest.length ? name : longest;
      }, ''),
    [processedLegCompetitors]
  );

  const legPositionChangeMap = useMemo(() => {
    if (selectedLeg == null || selectedLeg <= 1)
      return new Map<string, number>();
    const map = new Map<string, number>();
    for (const team of teamResults) {
      const legResult = team.legs.find(l => l.legNumber === selectedLeg);
      if (legResult?.positionChange != null) {
        map.set(legResult.runner.id, legResult.positionChange);
      }
    }
    return map;
  }, [teamResults, selectedLeg]);

  const hasContent =
    selectedTab === 'overall'
      ? teamResults.length > 0
      : processedLegCompetitors.length > 0;

  const autoFollowTargetLeg = useMemo(() => {
    if (maxLeg === 0) return null;
    const highestLegWithResults = allCompetitors.reduce(
      (highest, competitor) => {
        const leg = competitor.leg ?? 0;
        return hasRelayResultSignal(competitor) && leg > highest
          ? leg
          : highest;
      },
      0
    );
    return highestLegWithResults > 0
      ? Math.min(maxLeg, highestLegWithResults)
      : null;
  }, [allCompetitors, maxLeg]);

  useEffect(() => {
    if (!autoFollowEnabled || autoFollowTargetLeg == null) return;
    if (selectedTab !== autoFollowTargetLeg) {
      setSelectedTab(autoFollowTargetLeg);
    }
  }, [autoFollowEnabled, autoFollowTargetLeg, selectedTab]);

  const showFirstLegStartTimes = selectedLeg === 1;

  const getRelayLegTimeState = (
    competitor: RelayLegCompetitor
  ): { value: string; className: string; hideOnDesktop?: boolean } => {
    if (competitor.status === 'Active') {
      return getActiveTimeState(competitor.startTime, currentTime);
    }

    if (
      showFirstLegStartTimes &&
      competitor.status === 'Inactive' &&
      competitor.startTime
    ) {
      return {
        value: formatTimeToHms(competitor.startTime),
        className: 'text-muted-foreground',
        hideOnDesktop: true,
      };
    }

    if (competitor.time !== undefined && competitor.time !== null) {
      return { value: formatSecondsToTime(competitor.time), className: '' };
    }

    return { value: '-', className: 'text-muted-foreground' };
  };

  const handleClassChange = (classId: number) => {
    const cls = event.classes?.find(c => c.id === classId);
    if (!cls) return;
    const newSearchParams = new URLSearchParams(window.location.search);
    newSearchParams.set('class', cls.name);
    navigate({
      to: window.location.pathname,
      search: Object.fromEntries(newSearchParams),
      replace: true,
    });
    setSelectedClass(cls.name);
  };

  const handleManualTabChange = (tab: 'overall' | number) => {
    setAutoFollowEnabled(false);
    setSelectedTab(tab);
  };

  const handleAutoFollowToggle = () => {
    const nextEnabled = !autoFollowEnabled;
    setAutoFollowEnabled(nextEnabled);
    if (nextEnabled && autoFollowTargetLeg != null) {
      setSelectedTab(autoFollowTargetLeg);
    }
  };

  return (
    <ResultsViewport
      resetKey={`${selectedClassId}:${selectedTab}`}
      error={hasContent ? error : undefined}
      className="flex flex-col h-full"
    >
      {/* Nested below the Cat/Club/Live switcher, which owns `top-0`.
          ponytail: fixed offset matched to that switcher's height; if the two ever
          overlap, hoist both control rows into one sticky wrapper. */}
      <div className="no-print sticky top-[44px] z-[9] bg-background border-b border-line pb-2 mb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-0.5 p-0.5 bg-surface rounded-md">
            {(() => {
              const courseLength =
                currentClass?.course?.length ?? currentClass?.length ?? 0;
              return (
                <Button
                  variant={selectedTab === 'overall' ? 'default' : 'ghost'}
                  size="sm"
                  className={
                    courseLength > 0 ? 'h-auto py-0.5 px-2' : 'h-7 px-2'
                  }
                  onClick={() => handleManualTabChange('overall')}
                >
                  <span className="flex flex-col items-center leading-none gap-0.5">
                    <span className="text-xs font-medium">
                      {t('Pages.Event.Results.Relay.Overall')}
                    </span>
                    {courseLength > 0 && (
                      <span className="text-[9px] opacity-70 font-normal">
                        {(courseLength / 1000).toFixed(1)} km
                      </span>
                    )}
                  </span>
                </Button>
              );
            })()}
            {legs.map(leg => {
              const course = currentClass?.course;
              const courseLength = course?.length ?? null;
              const courseClimb = course?.climb ?? null;
              return (
                <Button
                  key={leg}
                  variant={selectedTab === leg ? 'default' : 'ghost'}
                  size="sm"
                  className={courseLength ? 'h-auto py-0.5 px-2' : 'h-7 px-2'}
                  onClick={() => handleManualTabChange(leg)}
                >
                  <span className="flex flex-col items-center leading-none gap-0.5">
                    <span className="text-xs font-medium">
                      {t('Pages.Event.Results.Relay.Leg', { number: leg })}
                    </span>
                    {courseLength != null && (
                      <span className="text-[9px] opacity-70 font-normal">
                        {(courseLength / 1000).toFixed(1)} km
                        {courseClimb ? ` · ${courseClimb} m` : ''}
                      </span>
                    )}
                  </span>
                </Button>
              );
            })}
            <Button
              variant={autoFollowEnabled ? 'default' : 'ghost'}
              size="sm"
              className="h-7 px-2 gap-1"
              disabled={maxLeg === 0}
              onClick={handleAutoFollowToggle}
            >
              <Radio className="w-3 h-3" />
              <span className="text-xs font-medium">
                {t('Pages.Event.Results.Relay.AutoFollow')}
              </span>
            </Button>
          </div>
          {event.classes && currentClass && (
            <EventCategorySwitcher
              classes={event.classes}
              selectedClass={selectedClassId ?? 0}
              onClassChange={handleClassChange}
              currentClass={currentClass}
            />
          )}
        </div>
      </div>

      {loading && !hasContent && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-6 h-6 animate-spin mr-2" />
          <span>{t('Pages.Event.Results.Loading')}</span>
        </div>
      )}

      {error && !hasContent && (
        <Alert
          severity="error"
          variant="outlined"
          title={t('Pages.Event.Results.Relay.ErrorLoading')}
        >
          {error.message}
        </Alert>
      )}

      {!loading && !error && !hasContent && (
        <Alert
          severity="info"
          variant="outlined"
          title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
        >
          {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
            view: t('Pages.Event.Alert.ViewResults'),
          })}
        </Alert>
      )}

      {selectedTab === 'overall' && (
        <RelayOverallView teams={teamResults} t={t} />
      )}

      {typeof selectedTab === 'number' &&
        processedLegCompetitors.length > 0 && (
          <div className="border border-border rounded-lg overflow-hidden">
            <div className={mobileResultsTableClassName}>
              <Table data-results-table="relay-leg">
                <TableHeader>
                  <TableRow className="bg-surface hover:bg-surface">
                    <TableHead className={headCellClassName}>#</TableHead>
                    <TableHead className={headCellClassName}>
                      {t('Pages.Event.Results.Relay.Name')}
                    </TableHead>
                    <TableHead className="h-8 px-2 text-xs hidden lg:table-cell">
                      {t('Pages.Event.Results.Relay.Club')}
                    </TableHead>
                    {showFirstLegStartTimes && (
                      <TableHead className="h-8 px-2 text-xs text-right hidden md:table-cell">
                        {t('Pages.Event.Results.Relay.Start')}
                      </TableHead>
                    )}
                    <TableHead className="h-8 px-2 text-right text-xs">
                      {t('Pages.Event.Results.Relay.Time')}
                    </TableHead>
                    {selectedLeg != null && selectedLeg > 1 && (
                      <TableHead className="h-8 px-2 text-right text-xs hidden sm:table-cell">
                        {t('Pages.Event.Results.Relay.Cumul')}
                      </TableHead>
                    )}
                    <TableHead className="h-8 px-2 text-right text-xs">
                      {t('Pages.Event.Results.Relay.Diff')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {processedLegCompetitors.map(competitor => {
                    const timeState = getRelayLegTimeState(competitor);
                    return (
                      <tr
                        key={competitor.id}
                        className="h-10 border-b border-line bg-background hover:bg-surface"
                      >
                        <TableCell
                          className="px-2 py-1 text-sm font-bold"
                          title={competitor.positionTooltip || ''}
                        >
                          <span className="inline-flex items-center gap-1">
                            <span>
                              {competitor.position}
                              {typeof competitor.position === 'number' && '.'}
                            </span>
                            {(() => {
                              const change = legPositionChangeMap.get(
                                competitor.id
                              );
                              if (change == null || change === 0) return null;
                              return <PositionChange change={change} />;
                            })()}
                          </span>
                        </TableCell>
                        <TableCell className="px-2 py-1 text-sm font-medium">
                          <div className="flex flex-col">
                            <ResultCompetitorName
                              competitor={competitor}
                              raceReport={false}
                            />
                            <MobileClubName
                              clubName={competitor.organisation}
                              referenceText={mobileClubWidthReference}
                              className="mt-0.5 block truncate text-left text-xs text-muted-foreground lg:hidden"
                            />
                          </div>
                        </TableCell>
                        <TableCell className="px-2 py-1 text-xs text-muted-foreground hidden lg:table-cell">
                          {competitor.organisation}
                        </TableCell>
                        {showFirstLegStartTimes && (
                          <TableCell className="px-2 py-1 text-right tabular-nums text-xs hidden md:table-cell">
                            {competitor.startTime
                              ? formatTimeToHms(competitor.startTime)
                              : '-'}
                          </TableCell>
                        )}
                        <TableCell
                          className={`px-2 py-1 text-right tabular-nums text-sm ${timeState.className} ${
                            competitor.isBestLegTime ? bestLegTimeClassName : ''
                          }`}
                        >
                          {timeState.hideOnDesktop ? (
                            <>
                              <span className="md:hidden">
                                {timeState.value}
                              </span>
                              <span className="hidden md:inline">&nbsp;</span>
                            </>
                          ) : (
                            timeState.value
                          )}
                        </TableCell>
                        {selectedLeg != null && selectedLeg > 1 && (
                          <TableCell className="px-2 py-1 text-right tabular-nums text-sm hidden sm:table-cell">
                            {competitor.cumulativeTime != null
                              ? formatSecondsToTime(competitor.cumulativeTime)
                              : '-'}
                          </TableCell>
                        )}
                        <TableCell className="px-2 py-1 text-sm text-right tabular-nums font-bold">
                          {competitor.loss != null
                            ? formatSignedLoss(competitor.loss)
                            : '-'}
                        </TableCell>
                      </tr>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
    </ResultsViewport>
  );
};

// Helper functions for data processing
const processCompetitors = (
  competitors: Competitor[],
  resultListMode?: string | null,
  radioCodes: readonly string[] = NO_RADIO_CODES
): ProcessedCompetitor[] => {
  // Unordered modes: keep the status-priority grouping, but sort alphabetically
  // within each status group instead of by race time.
  if (isUnorderedResultListMode(resultListMode)) {
    const sortedCompetitors = competitors
      .slice()
      .sort(compareByStatusPriorityThenName);
    return calculatePositions(sortedCompetitors);
  }

  const getSortableStartTime = (startTime?: string): number => {
    if (!startTime) return Number.POSITIVE_INFINITY;
    const timestamp = new Date(startTime).getTime();
    return Number.isNaN(timestamp) ? Number.POSITIVE_INFINITY : timestamp;
  };

  const sortedCompetitors = competitors.slice().sort((a, b) => {
    const statusA = getResultStatusPriority(a.status);
    const statusB = getResultStatusPriority(b.status);
    const startTimeDiff =
      getSortableStartTime(a.startTime) - getSortableStartTime(b.startTime);

    // If both have OK status, sort by time (fastest first)
    if (a.status === 'OK' && b.status === 'OK') {
      return (a.time || 0) - (b.time || 0);
    }

    // If only A has OK status, A comes before B
    if (a.status === 'OK' && b.status !== 'OK') {
      return -1;
    }

    // If only B has OK status, B comes before A
    if (a.status !== 'OK' && b.status === 'OK') {
      return 1;
    }

    // Keep competitors ordered by start time after startlist upload
    if (a.status === 'Inactive' && b.status === 'Inactive') {
      return startTimeDiff;
    }

    // Both don't have OK status - sort by status priority
    if (statusA !== statusB) {
      return statusA - statusB;
    }

    // Same status (both non-OK) - sort by start time
    return startTimeDiff;
  });

  // Runners on course with a radio split are slotted among the finishers by
  // their time at the last radio control they have passed.
  const okCompetitors = sortedCompetitors.filter(c => c.status === 'OK');
  const provisionalCompetitors = sortedCompetitors.filter(c =>
    isProvisionallyPlaced(c, radioCodes)
  );
  const remainingCompetitors = sortedCompetitors.filter(
    c => c.status !== 'OK' && !isProvisionallyPlaced(c, radioCodes)
  );

  return calculatePositions(
    [
      ...placeProvisional(okCompetitors, provisionalCompetitors, radioCodes),
      ...remainingCompetitors,
    ],
    radioCodes
  );
};

// Refactored calculatePositions function with proper TypeScript types
const calculatePositions = (
  runners: Competitor[],
  radioCodes: readonly string[] = NO_RADIO_CODES
): ProcessedCompetitor[] => {
  const finishedRunners = runners.filter(
    (runner): runner is Competitor & { time: number } =>
      runner.status === 'OK' && runner.time !== undefined
  );
  const { rankById, bestTime } = rankByTime(
    finishedRunners.map(r => ({ id: r.id, time: r.time }))
  );
  const radioRanks = buildRadioRanks(runners, radioCodes);
  const radioBestTimes = buildRadioBestTimes(runners, radioCodes);

  const withRadioRanks = (runner: ProcessedCompetitor): ProcessedCompetitor => {
    if (radioCodes.length === 0) return runner;
    const radioRankByCode = new Map<string, number>();
    const radioLossByCode = new Map<string, number>();
    for (const [code, rankByCompetitor] of radioRanks) {
      const rank = rankByCompetitor.get(runner.id);
      if (rank !== undefined) radioRankByCode.set(code, rank);
      const radioTime = getRadioTime(runner, code);
      const bestRadioTime = radioBestTimes.get(code);
      if (
        radioTime !== undefined &&
        bestRadioTime !== undefined &&
        radioTime > bestRadioTime
      ) {
        radioLossByCode.set(code, radioTime - bestRadioTime);
      }
    }
    return { ...runner, radioRankByCode, radioLossByCode };
  };

  const rankRunner = (runner: Competitor): ProcessedCompetitor => {
    const position = rankById.get(runner.id);

    if (position !== undefined) {
      const loss = computeLoss(runner.time, bestTime);

      // DŮLEŽITÉ: nepřidávat pole s hodnotou undefined
      return {
        ...runner,
        position,
        ...(loss !== undefined ? { loss } : {}),
      };
    }

    // Non-finished běžci
    const statusDisplay = getResultStatusDisplay(runner.status);

    return {
      ...runner,
      position: statusDisplay.emoji,
      positionTooltip: statusDisplay.tooltip,
    };
  };

  return runners.map(runner => withRadioRanks(rankRunner(runner)));
};
