import { gql } from '@apollo/client';
import { useMutation, useQuery } from '@apollo/client/react';
import { TFunction } from 'i18next';
import { CheckCircle2, Circle, Copy, Lock } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { DragDropFile } from '@/components/organisms';
import type { EventDataSourceValue } from '@repo/shared';
import { ExternallyManagedNotice } from './data-source/ExternallyManagedNotice';
import { formatDateTimeSeconds, getLocaleKey } from '@/lib/date';
import { toast } from '@/utils';

const SOURCE_LABELS: Record<string, string> = {
  IOF_XML: 'IOF XML',
  MEOS: 'MeOS MOP',
  API: 'OFeed API',
};

const IMPORT_FORMAT_LABELS: Record<string, string> = {
  IOF_XML: 'IOF XML v3',
  MEOS: 'MeOS MOP',
  API: 'OFeed API',
};

export type RadioControl = {
  id: number;
  code: string;
  type: string;
  radio: boolean;
};

type FileSectionStatus = {
  available: boolean;
  source?: string | null;
};

export type EventFilesStatus = {
  startList: FileSectionStatus;
  courses: FileSectionStatus & { definitionSource?: string | null };
  results: FileSectionStatus;
  radioControls: RadioControl[];
};

type EventFilesStatusData = {
  eventFilesStatus: EventFilesStatus;
};

export type EventImportStateEntry = {
  sourceType: string;
  payloadType: string;
  rawHash: string;
  creator?: string | null;
  externalStatus?: string | null;
  lastSuccessfulImportAt?: string | null;
  successCount: number;
  skippedCount: number;
};

type EventImportStatesData = {
  eventImportStates: EventImportStateEntry[];
};

export const GET_EVENT_FILES_STATUS = gql`
  query EventFilesStatus($eventId: String!) {
    eventFilesStatus(eventId: $eventId) {
      startList {
        available
        classesCount
        competitorsCount
        competitorsWithStartTimeCount
        source
      }
      courses {
        available
        coursesCount
        controlsCount
        courseControlsCount
        source
        definitionSource
      }
      results {
        available
        competitorsCount
        competitorsWithResultDataCount
        source
      }
      radioControls {
        id
        code
        type
        radio
      }
    }
  }
`;

export const GET_EVENT_IMPORT_STATES = gql`
  query EventImportStates($eventId: String!) {
    eventImportStates(eventId: $eventId) {
      sourceType
      payloadType
      rawHash
      creator
      externalStatus
      lastSuccessfulImportAt
      successCount
      skippedCount
    }
  }
`;

export const UPDATE_CONTROL_RADIO_FLAG = gql`
  mutation UpdateControlRadioFlag(
    $eventId: String!
    $controlId: Int!
    $radio: Boolean!
  ) {
    updateControlRadioFlag(
      eventId: $eventId
      controlId: $controlId
      radio: $radio
    ) {
      id
      radio
    }
  }
`;

interface FilesSettingsTabProps {
  t: TFunction;
  eventId: string;
  dataSource?: EventDataSourceValue | null;
}

const ImportStateMeta = ({
  importState,
}: {
  importState: EventImportStateEntry;
}) => {
  const { t, i18n } = useTranslation();
  const locale = getLocaleKey(i18n.language);

  const truncatedHash = `${importState.rawHash.slice(0, 8)}…`;

  const handleCopyHash = () => {
    void navigator.clipboard.writeText(importState.rawHash);
    toast({ title: t('Pages.Event.Settings.Files.ImportState.HashCopied') });
  };

  return (
    <>
      <Separator className="my-2" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>
          {t('Pages.Event.Settings.Files.ImportState.Source')}:{' '}
          {SOURCE_LABELS[importState.sourceType] ?? importState.sourceType}
        </span>
        {importState.lastSuccessfulImportAt ? (
          <span>
            {t('Pages.Event.Settings.Files.ImportState.LastSuccessfulImport')}:{' '}
            {formatDateTimeSeconds(importState.lastSuccessfulImportAt, locale)}
          </span>
        ) : null}
        {importState.creator ? (
          <span>
            {t('Pages.Event.Settings.Files.ImportState.Creator')}:{' '}
            {importState.creator}
          </span>
        ) : null}
        {importState.externalStatus ? (
          <span>
            {t('Pages.Event.Settings.Files.ImportState.ExternalStatus')}:{' '}
            {importState.externalStatus}
          </span>
        ) : null}
        <span>
          {t('Pages.Event.Settings.Files.ImportState.SuccessCount')}:{' '}
          {importState.successCount}
        </span>
        <span>
          {t('Pages.Event.Settings.Files.ImportState.SkippedCount')}:{' '}
          {importState.skippedCount}
        </span>
        <button
          type="button"
          onClick={handleCopyHash}
          className="inline-flex cursor-pointer items-center gap-1 tabular-nums transition-colors hover:text-ink"
          title={t('Pages.Event.Settings.Files.ImportState.CopyHash')}
        >
          <Copy className="h-3 w-3" />
          {truncatedHash}
        </button>
      </div>
    </>
  );
};

interface FileSectionProps {
  t: TFunction;
  title: string;
  available: boolean;
  helper?: string;
  disabled?: boolean;
  disabledHint?: string;
  note?: string;
  importState?: EventImportStateEntry | null;
}

const StatusIcon = ({ available, t }: { available: boolean; t: TFunction }) => {
  const label = available
    ? t('Pages.Event.Settings.Files.Available')
    : t('Pages.Event.Settings.Files.Missing');
  return available ? (
    <CheckCircle2
      className="h-5 w-5 shrink-0 text-success"
      aria-label={label}
    />
  ) : (
    <Circle
      className="h-5 w-5 shrink-0 text-muted-foreground"
      aria-label={label}
    />
  );
};

const FileSection = ({
  t,
  title,
  available,
  helper,
  disabled = false,
  disabledHint,
  note,
  importState,
}: FileSectionProps) => (
  <Card className={disabled ? 'opacity-60' : undefined}>
    <CardHeader>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {disabled ? (
            <Lock
              className="h-5 w-5 shrink-0 text-muted-foreground"
              aria-hidden
            />
          ) : (
            <StatusIcon available={available} t={t} />
          )}
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>
              {disabled
                ? t('Pages.Event.Settings.Files.Locked')
                : available
                  ? t('Pages.Event.Settings.Files.Available')
                  : t('Pages.Event.Settings.Files.Missing')}
            </CardDescription>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
          {importState
            ? (IMPORT_FORMAT_LABELS[importState.sourceType] ??
              importState.sourceType)
            : IMPORT_FORMAT_LABELS.IOF_XML}
        </span>
      </div>
    </CardHeader>
    <CardContent className="space-y-3">
      {helper ? (
        <p className="text-sm text-muted-foreground">{helper}</p>
      ) : null}
      {disabled ? (
        <p className="text-sm text-muted-foreground">
          {disabledHint ?? t('Pages.Event.Settings.Files.CoursesDisabledHint')}
        </p>
      ) : null}
      {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
      {importState ? <ImportStateMeta importState={importState} /> : null}
    </CardContent>
  </Card>
);

interface RadioControlsSectionProps {
  t: TFunction;
  eventId: string;
  coursesAvailable: boolean;
  controls: RadioControl[];
  onRefetch: () => Promise<unknown>;
}

const RadioControlsSection = ({
  t,
  eventId,
  coursesAvailable,
  controls,
  onRefetch,
}: RadioControlsSectionProps) => {
  const [updateRadioFlag] = useMutation(UPDATE_CONTROL_RADIO_FLAG);
  // Stays disabled until the refetched status shows the saved flag, so the
  // checkbox never flips back to the stale value in between.
  const [saving, setSaving] = useState(false);
  const selectedCount = controls.filter(control => control.radio).length;

  const handleToggle = async (control: RadioControl, radio: boolean) => {
    setSaving(true);
    try {
      await updateRadioFlag({
        variables: { eventId, controlId: control.id, radio },
      });
      await onRefetch();
    } catch (error) {
      console.error('Failed to update radio control flag:', error);
      toast({
        title: t('Pages.Event.Settings.Files.RadioControls.SaveError'),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t('Pages.Event.Settings.Files.RadioControls.Title')}
        </CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Files.RadioControls.Helper')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!coursesAvailable ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Event.Settings.Files.RadioControls.NoCourseData')}
          </p>
        ) : controls.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Event.Settings.Files.RadioControls.NoControls')}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-3">
              {controls.map(control => {
                const inputId = `radio-control-${control.id}`;
                return (
                  <div key={control.id} className="flex items-center gap-2">
                    <Checkbox
                      id={inputId}
                      checked={control.radio}
                      disabled={saving}
                      onCheckedChange={checked =>
                        void handleToggle(control, checked === true)
                      }
                    />
                    <Label htmlFor={inputId}>{control.code}</Label>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {t('Pages.Event.Settings.Files.RadioControls.Selected', {
                count: selectedCount,
              })}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export const FilesSettingsTab = ({
  t,
  eventId,
  dataSource = null,
}: FilesSettingsTabProps) => {
  const { data, loading, error, refetch } = useQuery<EventFilesStatusData>(
    GET_EVENT_FILES_STATUS,
    { variables: { eventId } }
  );

  const { data: importStatesData, refetch: refetchImportStates } =
    useQuery<EventImportStatesData>(GET_EVENT_IMPORT_STATES, {
      variables: { eventId },
    });

  const status = data?.eventFilesStatus;

  const importStates = importStatesData?.eventImportStates ?? [];

  // MOP payloads (MOPComplete/MOPDiff) carry start times and results in one
  // document, so a MeOS upload is the last import for both of those sections.
  // MOP has no course data, courses come from IOF XML or the course import API.
  const findImportState = (payloadType: string): EventImportStateEntry | null =>
    importStates
      .filter(
        s =>
          (s.sourceType === 'IOF_XML' && s.payloadType === payloadType) ||
          (s.sourceType === 'MEOS' && payloadType !== 'CourseData') ||
          (s.sourceType === 'API' && s.payloadType === payloadType)
      )
      .sort(
        (a, b) =>
          (Date.parse(b.lastSuccessfulImportAt ?? '') || 0) -
          (Date.parse(a.lastSuccessfulImportAt ?? '') || 0)
      )[0] ?? null;

  const handleUploaded = () => {
    void refetch();
    void refetchImportStates();
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-8 text-center text-destructive">
        <p>{error.message}</p>
      </div>
    );
  }

  if (!status) {
    return null;
  }

  const coursesUploadLocked =
    !status.startList.available && !status.results.available;

  // stored as 'iof' or 'api:<source>', only this source may upload the courses
  const courseSource = status.courses.definitionSource;
  const courseSourceNote = courseSource
    ? t('Pages.Event.Settings.Files.CoursesSource', {
        source:
          courseSource === 'iof'
            ? SOURCE_LABELS.IOF_XML
            : `${SOURCE_LABELS.API} (${courseSource.replace(/^api:/, '')})`,
      })
    : t('Pages.Event.Settings.Files.CoursesSourceUnset');

  return (
    <div className="space-y-6">
      {/* Course data stay manual for every source (MeOS needs them); start
          lists and results only where the source accepts manual uploads. */}
      <ExternallyManagedNotice source={dataSource} subject="uploads" />
      <DragDropFile
        eventId={eventId}
        hideHeader
        onUploadSuccess={handleUploaded}
      />

      <FileSection
        t={t}
        title={t('Pages.Event.Settings.Files.StartList')}
        available={status.startList.available}
        importState={findImportState('StartList')}
      />

      <FileSection
        t={t}
        title={t('Pages.Event.Settings.Files.Courses')}
        helper={t('Pages.Event.Settings.Files.CoursesHelper')}
        available={status.courses.available}
        disabled={coursesUploadLocked}
        note={courseSourceNote}
        importState={findImportState('CourseData')}
      />

      <RadioControlsSection
        t={t}
        eventId={eventId}
        coursesAvailable={status.courses.available}
        controls={status.radioControls}
        onRefetch={refetch}
      />

      <FileSection
        t={t}
        title={t('Pages.Event.Settings.Files.Results')}
        available={status.results.available}
        importState={findImportState('ResultList')}
      />
    </div>
  );
};
