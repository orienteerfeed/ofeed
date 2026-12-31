import { Alert, CountdownTimer } from '@/components/organisms';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  hasDisplayableCourseClimb,
  hasDisplayableCourseLength,
} from '@/lib/course-info';
import { formatDateTime, getLocaleKey } from '@/lib/date';
import { useUser } from '@/hooks/useAuth';
import { gql } from '@apollo/client';
import { useQuery, useSubscription } from '@apollo/client/react';
import { TFunction } from 'i18next';
import {
  ChartLine,
  Mountain,
  Route,
  Shuffle,
  Swords,
  Table2,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EventCategorySwitcher } from './EventCategorySwitcher';
import { SplitChart } from './SplitChart';
import { SplitDuel } from './SplitDuel';
import { SplitTable } from './SplitTable';

// GraphQL subscription
const SPLIT_PUBLICATION_STATUS = gql`
  query SplitPublicationStatus($classId: Int!) {
    splitPublicationStatus(classId: $classId) {
      eventId
      classId
      mode
      isPublished
      isAccessible
      publishAt
      reason
    }
  }
`;

const SPLIT_COURSE_DISTANCES = gql`
  query SplitCourseDistances($classId: Int!) {
    splitCourseDistances(classId: $classId) {
      totalLength
      controls {
        controlCode
        distance
      }
    }
  }
`;

const SPLIT_COMPETITORS_BY_CLASS_UPDATED = gql`
  subscription SplitCompetitorsByClassUpdated($classId: Int!) {
    splitCompetitorsByClassUpdated(classId: $classId) {
      id
      firstname
      lastname
      organisation
      finishTime
      time
      status
      splits {
        controlCode
        time
      }
      bibNumber
      startTime
    }
  }
`;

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

interface SubscriptionData {
  splitCompetitorsByClassUpdated: Competitor[];
}

interface SplitPublicationStatus {
  eventId: string;
  classId: number;
  mode: 'UNRESTRICTED' | 'LAST_START' | 'SCHEDULED' | 'DISABLED';
  isPublished: boolean;
  isAccessible: boolean;
  publishAt?: string | null;
  reason:
    | 'PUBLISHED'
    | 'WAITING_FOR_LAST_START'
    | 'WAITING_FOR_SCHEDULED'
    | 'DISABLED';
}

interface SplitPublicationStatusData {
  splitPublicationStatus: SplitPublicationStatus;
}

interface SplitCourseDistancesData {
  splitCourseDistances: {
    totalLength: number;
    controls: { controlCode: string; distance: number }[];
  } | null;
}

interface ClassIndividualSplitProps {
  t: TFunction;
  event: {
    id: string;
    name: string;
    classes: {
      id: number;
      name: string;
      length?: number;
      climb?: number;
    }[]; // Odstraněno Array<> a přidáno [] pro jasnější typ
  };
  selectedClass: number | null;
  onClassChange: (classId: number) => void;
  /** Event-wide view, controlled by the URL so it survives a reload. */
  crossClass?: {
    active: boolean;
    onActiveChange: (active: boolean) => void;
    content: React.ReactNode;
  };
}

export const ClassIndividualSplit: React.FC<ClassIndividualSplitProps> = ({
  t,
  event,
  selectedClass,
  onClassChange,
  crossClass,
}) => {
  const { i18n } = useTranslation();
  const user = useUser();
  const [view, setView] = useState('table');
  const crossActive = crossClass?.active ?? false;
  const changeView = (next: string) => {
    if (next !== 'cross-class') setView(next);
    crossClass?.onActiveChange(next === 'cross-class');
  };
  const [competitors, setCompetitors] = useState<Competitor[]>([]);

  const {
    data: splitPublicationData,
    previousData: previousSplitPublicationData,
    loading: splitPublicationLoading,
    error: splitPublicationError,
    refetch: refetchSplitPublicationStatus,
  } = useQuery<SplitPublicationStatusData>(SPLIT_PUBLICATION_STATUS, {
    variables: { classId: selectedClass || 0 },
    skip: !selectedClass,
    pollInterval: selectedClass ? 30000 : 0,
    fetchPolicy: 'network-only',
    notifyOnNetworkStatusChange: false,
  });

  const publication =
    splitPublicationData?.splitPublicationStatus ??
    previousSplitPublicationData?.splitPublicationStatus;
  const splitPublicationStatus =
    publication?.classId === selectedClass ? publication : null;

  // Optional course metadata scales the chart and can supply the table's control
  // sequence. Missing metadata must not prevent viewing recorded splits.
  const { data: courseDistancesData } = useQuery<SplitCourseDistancesData>(
    SPLIT_COURSE_DISTANCES,
    {
      variables: { classId: selectedClass || 0 },
      skip: !selectedClass || !splitPublicationStatus?.isAccessible,
    }
  );

  const { loading, error, data } = useSubscription<SubscriptionData>(
    SPLIT_COMPETITORS_BY_CLASS_UPDATED,
    {
      variables: { classId: selectedClass || 0 },
      skip: !selectedClass || !splitPublicationStatus?.isAccessible,
    }
  );

  useEffect(() => {
    setCompetitors([]);
  }, [selectedClass]);

  useEffect(() => {
    if (splitPublicationStatus && !splitPublicationStatus.isAccessible) {
      setCompetitors([]);
    }
  }, [splitPublicationStatus]);

  useEffect(() => {
    if (
      !splitPublicationStatus?.publishAt ||
      splitPublicationStatus.isAccessible
    ) {
      return;
    }

    const publishAtMs = new Date(splitPublicationStatus.publishAt).getTime();
    if (!Number.isFinite(publishAtMs)) {
      return;
    }

    const delay = publishAtMs - Date.now();
    if (delay <= 0) {
      void refetchSplitPublicationStatus();
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void refetchSplitPublicationStatus();
    }, delay);

    return () => window.clearTimeout(timeoutId);
  }, [refetchSplitPublicationStatus, splitPublicationStatus]);

  useEffect(() => {
    if (
      splitPublicationStatus?.isAccessible &&
      data?.splitCompetitorsByClassUpdated
    ) {
      setCompetitors(data.splitCompetitorsByClassUpdated);
    }
  }, [data, splitPublicationStatus?.isAccessible]);

  useEffect(() => {
    // Auto-select first class if none selected
    if (!selectedClass && event.classes.length > 0) {
      const firstClass = event.classes[0];
      if (firstClass) {
        onClassChange(firstClass.id);
      }
    }
  }, [selectedClass, event.classes, onClassChange]);

  const currentClass = event.classes.find(c => c.id === selectedClass);

  if (!currentClass) {
    return (
      <Alert severity="info" variant="outlined">
        {t(
          'Pages.Event.Splits.SelectClass',
          'Please select a class to view split times.'
        )}
      </Alert>
    );
  }

  if (splitPublicationError && !splitPublicationStatus && !crossActive) {
    return (
      <Alert
        severity="error"
        variant="outlined"
        title={t(
          'Pages.Event.Splits.Publication.ErrorTitle',
          'Split publication settings could not be loaded'
        )}
      >
        {splitPublicationError.message}
      </Alert>
    );
  }

  const showLength = hasDisplayableCourseLength(currentClass.length);
  const showClimb = hasDisplayableCourseClimb(currentClass);
  const courseLengthLabel = showLength
    ? `${((currentClass.length ?? 0) / 1000).toFixed(1)} km`
    : null;
  const courseClimbLabel = showClimb ? `${currentClass.climb ?? 0} m` : null;
  const splitPublishAt = splitPublicationStatus?.publishAt
    ? new Date(splitPublicationStatus.publishAt)
    : null;
  const locale = getLocaleKey(i18n.language);
  const splitPublishAtLabel =
    splitPublishAt && Number.isFinite(splitPublishAt.getTime())
      ? formatDateTime(splitPublishAt, locale)
      : null;
  const showPublicationAlert =
    Boolean(selectedClass) &&
    !splitPublicationLoading &&
    Boolean(splitPublicationStatus) &&
    !splitPublicationStatus?.isAccessible;
  const splitDataLoading =
    (!splitPublicationStatus && splitPublicationLoading) ||
    (Boolean(splitPublicationStatus?.isAccessible) &&
      loading &&
      competitors.length === 0);
  const splitDataError = splitPublicationStatus?.isAccessible ? error : null;
  const courseControlCodes =
    courseDistancesData?.splitCourseDistances?.controls.map(
      control => control.controlCode
    );

  const getPublicationAlertTitle = () => {
    if (splitPublicationStatus?.reason === 'DISABLED') {
      return t(
        'Pages.Event.Splits.Publication.DisabledTitle',
        'Split publication is disabled'
      );
    }

    return t(
      'Pages.Event.Splits.Publication.ScheduledTitle',
      'Split times are not published yet'
    );
  };

  const getPublicationAlertDescription = () => {
    if (!splitPublicationStatus) {
      return null;
    }

    if (splitPublicationStatus.reason === 'DISABLED') {
      return t(
        'Pages.Event.Splits.Publication.DisabledDescription',
        'Split times are not published for this event.'
      );
    }

    if (splitPublicationStatus.reason === 'WAITING_FOR_LAST_START') {
      if (splitPublishAtLabel) {
        return t(
          'Pages.Event.Splits.Publication.LastStartWithTime',
          'Split times will be published at the start of the last starter in this class: {{datetime}}.',
          { datetime: splitPublishAtLabel }
        );
      }

      return t(
        'Pages.Event.Splits.Publication.LastStartPending',
        'Split times will be published at the start of the last starter in this class.'
      );
    }

    if (!splitPublishAtLabel) {
      return t(
        'Pages.Event.Splits.Publication.ScheduledPending',
        'Split times will be published at the configured time.'
      );
    }

    return t(
      'Pages.Event.Splits.Publication.ScheduledDescription',
      'Split times will be published at {{datetime}}.',
      { datetime: splitPublishAtLabel }
    );
  };

  return (
    <div className="space-y-4">
      <Tabs
        value={crossActive ? 'cross-class' : view}
        onValueChange={changeView}
        className="w-full"
      >
        <div className="sticky top-0 z-10 bg-background border-b border-line pb-2 mb-2 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList className="flex h-auto min-h-9 w-auto max-w-full flex-wrap items-center gap-0.5 rounded-md bg-surface p-0.5">
              <TabsTrigger
                className="h-8 flex-none px-3 py-0 gap-1.5 rounded-[3px] border-0 text-xs font-medium text-ink-muted shadow-none transition-colors hover:text-ink data-[state=active]:border-transparent data-[state=active]:bg-raised data-[state=active]:text-ink data-[state=active]:shadow-sm"
                value="table"
              >
                <Table2 aria-hidden="true" className="size-3.5" />
                {t('Pages.Event.Splits.AllCompetitors')}
              </TabsTrigger>
              <TabsTrigger
                className="h-8 flex-none px-3 py-0 gap-1.5 rounded-[3px] border-0 text-xs font-medium text-ink-muted shadow-none transition-colors hover:text-ink data-[state=active]:border-transparent data-[state=active]:bg-raised data-[state=active]:text-ink data-[state=active]:shadow-sm"
                value="duel"
                disabled={!splitPublicationStatus?.isAccessible}
              >
                <Swords aria-hidden="true" className="size-3.5" />
                {t('Pages.Event.Splits.Duel.Title')}
              </TabsTrigger>
              <TabsTrigger
                className="h-8 flex-none px-3 py-0 gap-1.5 rounded-[3px] border-0 text-xs font-medium text-ink-muted shadow-none transition-colors hover:text-ink data-[state=active]:border-transparent data-[state=active]:bg-raised data-[state=active]:text-ink data-[state=active]:shadow-sm"
                value="chart"
              >
                <ChartLine aria-hidden="true" className="size-3.5" />
                {t('Pages.Event.Splits.Chart', 'Graf')}
              </TabsTrigger>
              {crossClass && (
                <TabsTrigger
                  className="h-8 flex-none px-3 py-0 gap-1.5 rounded-[3px] border-0 text-xs font-medium text-ink-muted shadow-none transition-colors hover:text-ink data-[state=active]:border-transparent data-[state=active]:bg-raised data-[state=active]:text-ink data-[state=active]:shadow-sm"
                  value="cross-class"
                >
                  <Shuffle aria-hidden="true" className="size-3.5" />
                  {t('Pages.Event.Splits.CrossClass.Title')}
                </TabsTrigger>
              )}
            </TabsList>

            {!crossActive && (
              <EventCategorySwitcher
                classes={event.classes}
                selectedClass={selectedClass}
                onClassChange={onClassChange}
                currentClass={currentClass}
                competitorsCount={competitors.length}
                loading={splitDataLoading}
              />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!crossActive && courseLengthLabel && (
            <Badge variant="secondary" className="gap-1 py-1">
              <Route className="w-3 h-3" />
              {courseLengthLabel}
            </Badge>
          )}
          {!crossActive && courseClimbLabel && (
            <Badge variant="secondary" className="gap-1 py-1">
              <Mountain className="w-3 h-3" />
              {courseClimbLabel}
            </Badge>
          )}
        </div>

        {crossClass && (
          <TabsContent value="cross-class" className="mt-4">
            {crossClass.content}
          </TabsContent>
        )}

        {!crossActive && showPublicationAlert && (
          <Alert
            className="mt-1"
            severity={
              splitPublicationStatus?.reason === 'DISABLED' ? 'warning' : 'info'
            }
            variant="outlined"
            title={getPublicationAlertTitle()}
          >
            <div className="space-y-3">
              <p>{getPublicationAlertDescription()}</p>
              {splitPublishAt && (
                <div className="space-y-2">
                  <p className="text-xs font-medium uppercase tracking-wide">
                    {t(
                      'Pages.Event.Splits.Publication.CountdownLabel',
                      'Countdown to publication'
                    )}
                  </p>
                  <CountdownTimer expiryDate={splitPublishAt} />
                </div>
              )}
            </div>
          </Alert>
        )}

        {!crossActive && !showPublicationAlert && (
          <>
            <TabsContent value="table" className="mt-4">
              <SplitTable
                competitors={competitors}
                courseControlCodes={courseControlCodes}
                isLoading={splitDataLoading}
                error={splitDataError ?? splitPublicationError}
              />
            </TabsContent>

            <TabsContent
              value="duel"
              forceMount
              className="mt-4 data-[state=inactive]:hidden"
            >
              {splitPublicationStatus?.isAccessible && (
                <SplitDuel
                  key={`${selectedClass}:${user?.id ?? 'guest'}`}
                  competitors={competitors}
                  courseCodes={courseControlCodes}
                  classId={selectedClass}
                  active={view === 'duel'}
                />
              )}
            </TabsContent>

            <TabsContent value="chart" className="mt-4">
              <SplitChart
                competitors={competitors}
                isLoading={splitDataLoading}
                error={splitDataError ?? splitPublicationError}
                courseDistances={
                  courseDistancesData?.splitCourseDistances ?? null
                }
              />
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
};
