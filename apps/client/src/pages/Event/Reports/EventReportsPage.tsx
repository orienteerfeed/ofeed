import { useQuery } from '@apollo/client/react';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { useEvent } from '@/hooks/useEvent';
import { useEventAccess } from '@/hooks/useEventAccess';
import type { EventUiPermission } from '@/lib/event-access';
import { EventManageLayout } from '@/templates/EventManageLayout';

import { useCashdeskSessions } from '../Office/useOfficeData';
import {
  buildCashdesk,
  buildOnCourse,
  buildPayments,
  buildResults,
  buildSplits,
  buildStartList,
  reportCsv,
  type ReportDocument,
} from './report-document';
import {
  COLUMNS_KINDS,
  GROUPINGS_BY_KIND,
  MAX_REPORT_COLUMNS,
  REPORT_BREAKS,
  REPORT_KINDS,
  REPORT_TIME_FORMATS,
  reportLayout,
  type ReportKind,
  type ReportSearch,
} from './report-search';
import {
  EVENT_REPORT,
  type EventReportQuery,
  type EventReportType,
  type EventReportVariables,
} from './reports.gql';
import { ReportSheet } from './ReportSheet';

const PERMISSIONS: Record<ReportKind, EventUiPermission> = {
  'start-list': 'startlist.read',
  results: 'results.read',
  splits: 'results.read',
  'on-course': 'competitors.read',
  payments: 'payments.read',
  cashdesk: 'payments.read',
};

const TYPES: Record<Exclude<ReportKind, 'cashdesk'>, EventReportType> = {
  'start-list': 'START_LIST',
  results: 'RESULTS',
  splits: 'SPLITS',
  'on-course': 'ON_COURSE',
  payments: 'PAYMENTS',
};

const BY_CLASS: readonly ReportKind[] = [
  'start-list',
  'results',
  'splits',
  'on-course',
];

export interface EventReportsPageProps {
  eventId: string;
  search: ReportSearch;
  onSearchChange: (search: ReportSearch) => void;
}

/** Organizer reports: choose, look at the sheet, print it or save it as CSV. */
export function EventReportsPage({
  eventId,
  search,
  onSearchChange,
}: EventReportsPageProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { event } = useEvent(eventId);
  const access = useEventAccess(eventId);

  const offered = access.can('reports.print')
    ? REPORT_KINDS.filter(kind => access.can(PERMISSIONS[kind]))
    : [];
  const kind =
    search.report && offered.includes(search.report)
      ? search.report
      : offered[0];
  const groupings = kind ? GROUPINGS_BY_KIND[kind] : [];
  const by =
    search.by && groupings.includes(search.by)
      ? search.by
      : (groupings[0] ?? 'class');

  const layout = reportLayout(kind ?? 'start-list', by, search);
  const reportKind = kind && kind !== 'cashdesk' ? kind : null;
  const query = useQuery<EventReportQuery, EventReportVariables>(EVENT_REPORT, {
    variables: {
      eventId,
      type: reportKind ? TYPES[reportKind] : 'START_LIST',
      splits: reportKind === 'splits',
    },
    skip: !reportKind,
    // A printed report must show the data of now, and the same competitor has
    // different fields per report.
    fetchPolicy: 'no-cache',
    notifyOnNetworkStatusChange: true,
  });
  const cashdesk = useCashdeskSessions(eventId, kind === 'cashdesk');

  const report = reportKind ? query.data?.eventReport : undefined;
  const sessions = kind === 'cashdesk' ? cashdesk.data : undefined;
  const timezone = event?.timezone || 'UTC';
  const document = useMemo((): ReportDocument | null => {
    const context = { t, locale };
    if (kind === 'cashdesk') {
      return sessions ? buildCashdesk(sessions, timezone, context) : null;
    }
    // While another report loads, the previous data must not be shown as it.
    if (!report || !kind || report.type !== TYPES[kind]) return null;
    const options = { by, classId: search.classId };
    switch (kind) {
      case 'start-list':
        return buildStartList(report, context, {
          ...options,
          vacant: layout.vacant,
          time: layout.time,
        });
      case 'results':
        return buildResults(report, context, options);
      case 'splits':
        return buildSplits(report, context, options);
      case 'on-course':
        return buildOnCourse(report, context, options);
      case 'payments':
        return buildPayments(report, context);
    }
  }, [
    t,
    locale,
    kind,
    by,
    search.classId,
    layout.vacant,
    layout.time,
    report,
    sessions,
    timezone,
  ]);

  const error = kind === 'cashdesk' ? cashdesk.error : query.error;
  const loading = kind === 'cashdesk' ? cashdesk.isFetching : query.loading;
  const empty = document !== null && document.groups.length === 0;
  const ready = document !== null && !empty;
  const fileName = `${kind ?? 'report'}-${event?.slug || eventId}`;

  const refresh = () => {
    if (kind === 'cashdesk') void cashdesk.refetch();
    // The error is rendered from the query state.
    else void query.refetch().catch(() => undefined);
  };
  const print = () => {
    // Browsers offer the page title as the PDF file name.
    const title = window.document.title;
    window.document.title = fileName;
    try {
      window.print();
    } finally {
      window.document.title = title;
    }
  };
  const download = () => {
    if (!document) return;
    const url = URL.createObjectURL(
      new Blob([reportCsv(document, t('Pages.Reports.Columns.Group'))], {
        type: 'text/csv;charset=utf-8;',
      })
    );
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `${fileName}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <EventManageLayout eventId={eventId} active="reports">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
            {t('Pages.Reports.Title')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t('Pages.Reports.Description')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={refresh}
            disabled={!kind || loading}
          >
            <RefreshCw aria-hidden="true" />
            {t('Pages.Reports.Refresh')}
          </Button>
          <Button variant="outline" onClick={download} disabled={!ready}>
            <Download aria-hidden="true" />
            {t('Pages.Reports.Csv')}
          </Button>
          <Button onClick={print} disabled={!ready}>
            <Printer aria-hidden="true" />
            {t('Pages.Reports.Print')}
          </Button>
        </div>
      </header>

      {!access.loading && offered.length === 0 && (
        <p role="alert" className="text-sm text-destructive">
          {t('Pages.Reports.NoPermission')}
        </p>
      )}

      {kind && (
        <div className="space-y-4">
          <div
            role="group"
            aria-label={t('Pages.Reports.Choose')}
            className="flex flex-wrap gap-2"
          >
            {offered.map(item => (
              <Button
                key={item}
                size="sm"
                variant={item === kind ? 'default' : 'outline'}
                aria-pressed={item === kind}
                onClick={() => onSearchChange({ ...search, report: item })}
              >
                {t(`Pages.Reports.Kinds.${item}`)}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-4">
            {groupings.length > 1 && (
              <div className="grid gap-1.5">
                <Label htmlFor="report-by">{t('Pages.Reports.By.Label')}</Label>
                <NativeSelect
                  id="report-by"
                  value={by}
                  onChange={change => {
                    const next = groupings.find(
                      item => item === change.target.value
                    );
                    onSearchChange({ ...search, by: next });
                  }}
                >
                  {groupings.map(item => (
                    <option key={item} value={item}>
                      {t(`Pages.Reports.By.${item}`)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {BY_CLASS.includes(kind) && (
              <div className="grid gap-1.5">
                <Label htmlFor="report-class">
                  {t('Pages.Reports.Columns.Class')}
                </Label>
                <NativeSelect
                  id="report-class"
                  value={search.classId ?? ''}
                  onChange={change =>
                    onSearchChange({
                      ...search,
                      classId: Number(change.target.value) || undefined,
                    })
                  }
                >
                  <option value="">{t('Pages.Reports.AllClasses')}</option>
                  {report?.classes.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {COLUMNS_KINDS.includes(kind) && (
              <div className="grid gap-1.5">
                <Label htmlFor="report-columns">
                  {t('Pages.Reports.Layout.Columns')}
                </Label>
                <NativeSelect
                  id="report-columns"
                  value={layout.columns}
                  onChange={change =>
                    onSearchChange({
                      ...search,
                      columns: Number(change.target.value) || undefined,
                    })
                  }
                >
                  {Array.from({ length: MAX_REPORT_COLUMNS }, (_, index) => (
                    <option key={index} value={index + 1}>
                      {index + 1}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="report-breaks">
                {t('Pages.Reports.Layout.Break')}
              </Label>
              <NativeSelect
                id="report-breaks"
                value={layout.breaks}
                onChange={change =>
                  onSearchChange({
                    ...search,
                    // The older `pages` link must not win over the choice.
                    pages: undefined,
                    breaks: REPORT_BREAKS.find(
                      item => item === change.target.value
                    ),
                  })
                }
              >
                {REPORT_BREAKS.filter(
                  item => item !== 'column' || layout.columns > 1
                ).map(item => (
                  <option key={item} value={item}>
                    {t(`Pages.Reports.Layout.Breaks.${item}`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {kind === 'start-list' && (
              <div className="grid gap-1.5">
                <Label htmlFor="report-time">
                  {t('Pages.Reports.Layout.TimeFormat')}
                </Label>
                <NativeSelect
                  id="report-time"
                  value={layout.time}
                  onChange={change =>
                    onSearchChange({
                      ...search,
                      time: REPORT_TIME_FORMATS.find(
                        item => item === change.target.value
                      ),
                    })
                  }
                >
                  {REPORT_TIME_FORMATS.map(item => (
                    <option key={item} value={item}>
                      {t(`Pages.Reports.Layout.TimeFormats.${item}`)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {kind === 'start-list' && (
              <div className="flex h-10 items-center gap-2">
                <Checkbox
                  id="report-vacant"
                  checked={layout.vacant}
                  disabled={by === 'club'}
                  onCheckedChange={checked =>
                    onSearchChange({
                      ...search,
                      vacant: checked === true || undefined,
                    })
                  }
                />
                <Label htmlFor="report-vacant">
                  {t('Pages.Reports.Layout.Vacant')}
                </Label>
              </div>
            )}
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {t('Pages.Reports.Failed', { message: error.message })}
            </p>
          ) : document === null ? (
            <p role="status" className="text-sm text-ink-muted">
              {t('Pages.Reports.Loading')}
            </p>
          ) : empty ? (
            <p role="status" className="text-sm text-ink-muted">
              {t('Pages.Reports.Empty')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <ReportSheet
                document={document}
                event={event}
                generatedAt={report?.generatedAt ?? cashdesk.dataUpdatedAt}
                columns={layout.columns}
                breaks={layout.breaks}
              />
            </div>
          )}
        </div>
      )}
    </EventManageLayout>
  );
}
