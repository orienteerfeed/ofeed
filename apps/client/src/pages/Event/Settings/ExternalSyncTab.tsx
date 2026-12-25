import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';
import {
  SYNC_MODES,
  type FieldChange,
  type FieldValue,
  type SyncMode,
} from '@repo/event-core';
import type { ExternalSyncEntity, ExternalSyncResolution } from '@repo/shared';
import { CloudDownload, Loader2, RefreshCw, Undo2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  useExternalSyncApply,
  useExternalSyncPreview,
  useExternalSyncRuns,
  type ExternalSyncPreview,
} from './useExternalSync';

/** Rows shown per list; the summary always has the full counts. */
const LIST_LIMIT = 50;
const K = 'Pages.Event.Settings.Sync';

const SYNC_FIELDS = [
  // event
  'name',
  'organizer',
  'location',
  'latitude',
  'longitude',
  'ranking',
  'coefRanking',
  'startsAt',
  // class
  'length',
  'climb',
  'controlsCount',
  'fee',
  'minAge',
  'maxAge',
  'sex',
  // competitor
  'firstname',
  'lastname',
  'registration',
  'card',
  'classExternalId',
  'license',
  'nationality',
  'club',
] as const;
type SyncField = (typeof SYNC_FIELDS)[number];
const PROTECTIONS = [
  'PAYMENTS',
  'START_TIME',
  'READOUTS',
  'PUNCHES',
  'RESULT_DECISIONS',
  'RESULT',
] as const;
type Protection = (typeof PROTECTIONS)[number];
type SummaryKey =
  | 'eventChanges'
  | 'classCreate'
  | 'classUpdate'
  | 'create'
  | 'matched'
  | 'update'
  | 'unchanged'
  | 'conflict'
  | 'archive'
  | 'blockedArchive'
  | 'skipped'
  | 'blocked';

const isSyncField = (field: string): field is SyncField =>
  (SYNC_FIELDS as readonly string[]).includes(field);
const isProtection = (item: string): item is Protection =>
  (PROTECTIONS as readonly string[]).includes(item);

type Resolution = ExternalSyncResolution & { entity: ExternalSyncEntity };
const sameTarget = (a: Resolution, b: Resolution) =>
  a.entity === b.entity && a.externalId === b.externalId && a.field === b.field;

interface OpenConflict {
  entity: ExternalSyncEntity;
  externalId: string;
  conflicts: { field: string; local: FieldValue; incoming: FieldValue }[];
}

function openConflicts(preview: ExternalSyncPreview): OpenConflict[] {
  return [
    ...preview.eventPlan.conflicts.map(item => ({
      entity: 'EVENT' as const,
      ...item,
    })),
    ...preview.classPlan.conflicts.map(item => ({
      entity: 'CLASS' as const,
      ...item,
    })),
    ...preview.plan.conflicts.map(item => ({
      entity: 'COMPETITOR' as const,
      ...item,
    })),
  ];
}

/** Labels and value formatting shared by the preview sections. */
function useSyncFormat(preview: ExternalSyncPreview | undefined) {
  const { t, i18n } = useTranslation();
  const dateTime = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [i18n.language]
  );
  const classNames = new Map([
    ...(preview?.classes ?? []).map(item => [item.externalId, item.name]),
    ...(preview?.classPlan.creates ?? []).map(item => [
      item.externalId,
      String(item.fields.name),
    ]),
  ] as [string, string][]);
  const field = (name: string) =>
    isSyncField(name) ? t(`${K}.Field.${name}`) : name;
  const value = (name: string, raw: FieldValue | undefined): string => {
    if (raw === null || raw === undefined || raw === '') return '—';
    switch (name) {
      case 'classExternalId': {
        const text = String(raw);
        return text.startsWith('local:')
          ? t(`${K}.LocalClass`)
          : (classNames.get(text) ?? text);
      }
      case 'startsAt': {
        const date = new Date(String(raw));
        return Number.isNaN(date.getTime())
          ? String(raw)
          : dateTime.format(date);
      }
      case 'ranking':
        return raw === true ? t(`${K}.Yes`) : t(`${K}.No`);
      case 'sex':
        return raw === 'M' || raw === 'F' || raw === 'B'
          ? t(`${K}.Sex.${raw}`)
          : String(raw);
      case 'length':
      case 'climb':
        return `${String(raw)} m`;
      case 'club': {
        const clubName = preview?.clubs[String(raw)];
        return clubName && clubName !== raw
          ? `${String(raw)} – ${clubName}`
          : String(raw);
      }
      default:
        return String(raw);
    }
  };
  const record = (entity: ExternalSyncEntity, externalId: string) => {
    if (entity === 'EVENT') return t(`${K}.EventRecord`);
    if (entity === 'CLASS')
      return t(`${K}.ClassRecord`, {
        name: classNames.get(externalId) ?? externalId,
      });
    const label = preview?.labels[externalId];
    if (!label) return externalId;
    return label.registration
      ? `${label.name} (${label.registration})`
      : label.name;
  };
  return { field, value, record };
}

export interface ExternalSyncTabProps {
  eventId: string;
  externalEventId: string;
}

/**
 * ORIS synchronization (ADR 0021): ORIS is the source of the event details,
 * classes and competitors. Choose a mode, review the dry-run preview, decide
 * conflicts and apply. The server re-plans on apply and refuses when
 * anything changed since this preview.
 */
export function ExternalSyncTab({
  eventId,
  externalEventId,
}: ExternalSyncTabProps) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<SyncMode>('FULL');
  const [resolutions, setResolutions] = useState<Resolution[]>([]);
  const [applyError, setApplyError] = useState<unknown>(null);
  const preview = useExternalSyncPreview(eventId);
  const apply = useExternalSyncApply(eventId);
  const runs = useExternalSyncRuns(eventId);
  const data = preview.data;
  const current = data && data.mode === mode ? data : undefined;
  const format = useSyncFormat(current ?? data);

  const load = (next: Resolution[]) => {
    setApplyError(null);
    preview.mutate({ mode, resolutions: next });
  };

  const decide = (decisions: Resolution[]) => {
    const next = [
      ...resolutions.filter(
        item => !decisions.some(decision => sameTarget(item, decision))
      ),
      ...decisions,
    ];
    setResolutions(next);
    load(next);
  };

  const undo = (resolution: Resolution) => {
    const next = resolutions.filter(item => item !== resolution);
    setResolutions(next);
    load(next);
  };

  const changeMode = (next: SyncMode) => {
    setMode(next);
    setResolutions([]);
    setApplyError(null);
    preview.reset();
  };

  const runApply = async () => {
    if (!current) return;
    setApplyError(null);
    try {
      const result = await apply.mutateAsync({
        mode,
        resolutions,
        planHash: current.planHash,
      });
      toast({
        title: t(`${K}.Applied`),
        description: t(`${K}.AppliedDescription`, {
          classCreate: result.summary.classCreate,
          classUpdate: result.summary.classUpdate,
          create: result.summary.create,
          update: result.summary.update,
          archive: result.summary.archive,
        }),
        variant: 'success',
      });
      setResolutions([]);
      preview.reset();
    } catch (cause: unknown) {
      // Typically PLAN_CHANGED: show the reason and the current plan.
      setApplyError(cause);
      preview.mutate({ mode, resolutions });
    }
  };

  const formatDate = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'short',
        timeStyle: 'short',
      }),
    [i18n.language]
  );

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>{t(`${K}.Title`)}</CardTitle>
          <CardDescription>
            {t(`${K}.Description`, { externalEventId })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <fieldset
            className="grid gap-2 sm:grid-cols-2"
            disabled={preview.isPending || apply.isPending}
          >
            <legend className="mb-2 text-sm font-medium">
              {t(`${K}.ModeLegend`)}
            </legend>
            {SYNC_MODES.map(option => {
              const id = `external-sync-mode-${option}`;
              return (
                <div
                  key={option}
                  className="flex items-start gap-3 rounded-md border border-line p-3"
                >
                  <input
                    id={id}
                    type="radio"
                    name="external-sync-mode"
                    value={option}
                    className="mt-1 h-4 w-4 accent-primary"
                    checked={mode === option}
                    aria-describedby={`${id}-hint`}
                    onChange={() => changeMode(option)}
                  />
                  <label htmlFor={id} className="min-w-0 text-sm">
                    <span className="block font-medium">
                      {t(`${K}.Mode.${option}`)}
                    </span>
                    <span
                      id={`${id}-hint`}
                      className="block text-xs text-ink-muted"
                    >
                      {t(`${K}.ModeHint.${option}`)}
                    </span>
                  </label>
                </div>
              );
            })}
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={current ? 'outline' : 'default'}
              onClick={() => load(resolutions)}
              disabled={preview.isPending || apply.isPending}
            >
              {preview.isPending ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw aria-hidden className="h-4 w-4" />
              )}
              {current ? t(`${K}.Refresh`) : t(`${K}.Preview`)}
            </Button>
            {current ? (
              <ApplyButton
                preview={current}
                pending={apply.isPending || preview.isPending}
                onConfirm={() => void runApply()}
              />
            ) : null}
          </div>

          {applyError ? (
            <ApiErrorAlert error={applyError} title={t(`${K}.ApplyFailed`)} />
          ) : null}
          {preview.error ? <ApiErrorAlert error={preview.error} /> : null}

          {resolutions.length > 0 ? (
            <Section title={t(`${K}.Decisions.Title`)}>
              <ul className="space-y-1 text-sm">
                {resolutions.map(resolution => (
                  <li
                    key={`${resolution.entity}:${resolution.externalId}:${resolution.field}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0">
                      {format.record(resolution.entity, resolution.externalId)}{' '}
                      · {format.field(resolution.field)}:{' '}
                      {resolution.choose === 'LOCAL'
                        ? t(`${K}.Conflicts.KeepLocal`)
                        : t(`${K}.Conflicts.TakeIncoming`)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => undo(resolution)}
                      disabled={preview.isPending}
                    >
                      <Undo2 aria-hidden className="h-4 w-4" />
                      {t(`${K}.Decisions.Undo`)}
                    </Button>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {current ? (
            <PreviewDetails
              preview={current}
              pending={preview.isPending}
              onDecide={decide}
            />
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t(`${K}.History.Title`)}</CardTitle>
        </CardHeader>
        <CardContent>
          {runs.isPending ? (
            <SectionLoading label={t(`${K}.History.Loading`)} />
          ) : runs.error ? (
            <ApiErrorAlert error={runs.error} />
          ) : runs.data && runs.data.length > 0 ? (
            <ul className="space-y-3 text-sm">
              {runs.data.map(run => (
                <li key={run.id} className="border-b border-line pb-2">
                  <span className="block font-medium">
                    {formatDate.format(new Date(run.startedAt))} ·{' '}
                    {t(`${K}.Mode.${run.mode}`, { defaultValue: run.mode })}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    {t(`${K}.History.Result`, {
                      classCreate: run.summary.classCreate ?? 0,
                      classUpdate: run.summary.classUpdate ?? 0,
                      create: run.summary.create ?? 0,
                      update: run.summary.update ?? 0,
                      archive: run.summary.archive ?? 0,
                      conflict: run.summary.conflict ?? 0,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">{t(`${K}.History.Empty`)}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function More({ total }: { total: number }) {
  const { t } = useTranslation();
  if (total <= LIST_LIMIT) return null;
  return (
    <p className="text-xs text-ink-muted">
      {t(`${K}.More`, { count: total - LIST_LIMIT })}
    </p>
  );
}

function ApplyButton({
  preview,
  pending,
  onConfirm,
}: {
  preview: ExternalSyncPreview;
  pending: boolean;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  const { summary } = preview.plan;
  const conflicts = openConflicts(preview).length;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" disabled={pending}>
          {t(`${K}.Apply`)}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(`${K}.ConfirmTitle`)}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(`${K}.ConfirmDescription`, {
              eventChanges: preview.eventPlan.updates[0]?.changes.length ?? 0,
              classCreate: preview.classPlan.summary.create,
              classUpdate: preview.classPlan.summary.update,
              create: summary.create,
              update: summary.update,
              archive: summary.archive,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {conflicts > 0 ? (
          <p className="text-sm text-ink-muted">
            {t(`${K}.ConfirmConflicts`, { count: conflicts })}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>{t(`${K}.Cancel`)}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {t(`${K}.Confirm`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ChangeList({
  changes,
  format,
}: {
  changes: FieldChange[];
  format: ReturnType<typeof useSyncFormat>;
}) {
  return (
    <ul className="ml-4 text-ink-muted">
      {changes.map(change => (
        <li key={change.field}>
          {format.field(change.field)}:{' '}
          {format.value(change.field, change.from)} →{' '}
          {format.value(change.field, change.to)}
        </li>
      ))}
    </ul>
  );
}

function PreviewDetails({
  preview,
  pending,
  onDecide,
}: {
  preview: ExternalSyncPreview;
  pending: boolean;
  onDecide: (decisions: Resolution[]) => void;
}) {
  const { t } = useTranslation();
  const format = useSyncFormat(preview);
  const { plan, classPlan, eventPlan } = preview;
  const conflicts = openConflicts(preview);
  const label = (externalId: string) => format.record('COMPETITOR', externalId);
  const eventChanges = eventPlan.updates[0]?.changes ?? [];

  const counts: [SummaryKey, number][] = [
    ['eventChanges', eventChanges.length],
    ['classCreate', classPlan.summary.create],
    ['classUpdate', classPlan.summary.update],
    ['conflict', conflicts.length],
    ['create', plan.summary.create],
    ['matched', preview.matched.length],
    ['update', plan.summary.update],
    ['unchanged', plan.summary.unchanged],
    ['archive', plan.summary.archive],
    ['blockedArchive', plan.summary.blockedArchive],
    ['skipped', plan.summary.skipped + classPlan.summary.skipped],
    ['blocked', preview.blocked.length],
  ];

  return (
    <div className="space-y-6" aria-busy={pending}>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {counts.map(([key, count]) => (
          <div key={key} className="rounded-md border border-line p-2">
            <dt className="text-xs text-ink-muted">
              {t(`${K}.Summary.${key}`)}
            </dt>
            <dd className="text-lg font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>

      {conflicts.length > 0 ? (
        <Section
          title={t(`${K}.Conflicts.Title`)}
          action={
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() =>
                onDecide(
                  conflicts.flatMap(record =>
                    record.conflicts.map(conflict => ({
                      entity: record.entity,
                      externalId: record.externalId,
                      field: conflict.field,
                      choose: 'INCOMING' as const,
                    }))
                  )
                )
              }
            >
              <CloudDownload aria-hidden className="h-4 w-4" />
              {t(`${K}.Conflicts.TakeAll`)}
            </Button>
          }
        >
          <p className="text-xs text-ink-muted">
            {t(`${K}.Conflicts.Description`)}
          </p>
          <ul className="space-y-3">
            {conflicts.slice(0, LIST_LIMIT).map(record => (
              <li
                key={`${record.entity}:${record.externalId}`}
                className="rounded-md border border-line p-3 text-sm"
              >
                <p className="font-medium">
                  {format.record(record.entity, record.externalId)}
                </p>
                {record.conflicts.map(conflict => (
                  <div
                    key={conflict.field}
                    className="mt-2 flex flex-wrap items-center gap-2"
                  >
                    <span className="min-w-28 text-ink-muted">
                      {format.field(conflict.field)}
                    </span>
                    {(['LOCAL', 'INCOMING'] as const).map(choose => (
                      <Button
                        key={choose}
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          onDecide([
                            {
                              entity: record.entity,
                              externalId: record.externalId,
                              field: conflict.field,
                              choose,
                            },
                          ])
                        }
                      >
                        {choose === 'LOCAL'
                          ? t(`${K}.Conflicts.KeepLocalValue`, {
                              value: format.value(
                                conflict.field,
                                conflict.local
                              ),
                            })
                          : t(`${K}.Conflicts.TakeIncomingValue`, {
                              value: format.value(
                                conflict.field,
                                conflict.incoming
                              ),
                            })}
                      </Button>
                    ))}
                  </div>
                ))}
              </li>
            ))}
          </ul>
          <More total={conflicts.length} />
        </Section>
      ) : null}

      {eventChanges.length > 0 ? (
        <Section title={t(`${K}.Changes.Event`)}>
          <div className="text-sm">
            <ChangeList changes={eventChanges} format={format} />
          </div>
        </Section>
      ) : null}

      {classPlan.creates.length > 0 ? (
        <Section title={t(`${K}.Changes.ClassCreate`)}>
          <ul className="space-y-1 text-sm">
            {classPlan.creates.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                <span className="font-medium">
                  {String(record.fields.name)}
                </span>
                <span className="text-ink-muted">
                  {(['length', 'climb', 'controlsCount', 'fee'] as const)
                    .filter(field => record.fields[field] != null)
                    .map(
                      field =>
                        ` · ${format.field(field)} ${format.value(field, record.fields[field])}`
                    )
                    .join('')}
                </span>
              </li>
            ))}
          </ul>
          <More total={classPlan.creates.length} />
        </Section>
      ) : null}

      {classPlan.updates.length > 0 ? (
        <Section title={t(`${K}.Changes.ClassUpdate`)}>
          <ul className="space-y-2 text-sm">
            {classPlan.updates.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                <span className="font-medium">
                  {format.record('CLASS', record.externalId)}
                </span>
                <ChangeList changes={record.changes} format={format} />
              </li>
            ))}
          </ul>
          <More total={classPlan.updates.length} />
        </Section>
      ) : null}

      {plan.creates.length > 0 ? (
        <Section title={t(`${K}.Changes.Create`)}>
          <ul className="space-y-1 text-sm">
            {plan.creates.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                {label(record.externalId)} ·{' '}
                {format.value('classExternalId', record.fields.classExternalId)}
              </li>
            ))}
          </ul>
          <More total={plan.creates.length} />
        </Section>
      ) : null}

      {preview.matched.length > 0 ? (
        <Section title={t(`${K}.Changes.Matched`)}>
          <p className="text-xs text-ink-muted">
            {t(`${K}.Changes.MatchedHint`)}
          </p>
          <ul className="space-y-1 text-sm">
            {preview.matched.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                {label(record.externalId)} ·{' '}
                <span className="text-ink-muted">
                  {t(`${K}.MatchedBy.${record.matchedBy}`)}
                </span>
              </li>
            ))}
          </ul>
          <More total={preview.matched.length} />
        </Section>
      ) : null}

      {plan.updates.length > 0 ? (
        <Section title={t(`${K}.Changes.Update`)}>
          <ul className="space-y-2 text-sm">
            {plan.updates.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                <span className="font-medium">{label(record.externalId)}</span>
                {record.restore ? (
                  <span className="ml-2 text-xs text-ink-muted">
                    {t(`${K}.Changes.Restore`)}
                  </span>
                ) : null}
                <ChangeList changes={record.changes} format={format} />
              </li>
            ))}
          </ul>
          <More total={plan.updates.length} />
        </Section>
      ) : null}

      {plan.archives.length > 0 ? (
        <Section title={t(`${K}.Changes.Archive`)}>
          <p className="text-xs text-ink-muted">
            {t(`${K}.Changes.ArchiveHint`)}
          </p>
          <ul className="space-y-1 text-sm">
            {plan.archives.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>{label(record.externalId)}</li>
            ))}
          </ul>
          <More total={plan.archives.length} />
        </Section>
      ) : null}

      {plan.blockedArchives.length > 0 ? (
        <Section title={t(`${K}.Changes.BlockedArchive`)}>
          <ul className="space-y-1 text-sm">
            {plan.blockedArchives.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                {label(record.externalId)} ·{' '}
                <span className="text-ink-muted">
                  {record.reason === 'PROTECTED'
                    ? record.protections
                        .map(item =>
                          isProtection(item)
                            ? t(`${K}.Protection.${item}`)
                            : item
                        )
                        .join(', ')
                    : t(`${K}.BlockReason.${record.reason}`)}
                </span>
              </li>
            ))}
          </ul>
          <More total={plan.blockedArchives.length} />
        </Section>
      ) : null}

      {preview.blocked.length > 0 ? (
        <Section title={t(`${K}.Changes.Blocked`)}>
          <ul className="space-y-1 text-sm">
            {preview.blocked.slice(0, LIST_LIMIT).map(record => (
              <li key={record.externalId}>
                {label(record.externalId)} ·{' '}
                <span className="text-ink-muted">
                  {record.reason === 'AMBIGUOUS_MATCH'
                    ? t(`${K}.BlockReason.AMBIGUOUS_MATCH`, {
                        candidates: record.candidates,
                      })
                    : t(`${K}.BlockReason.CLASS_NOT_FOUND`, {
                        className: record.classExternalId,
                      })}
                </span>
              </li>
            ))}
          </ul>
          <More total={preview.blocked.length} />
        </Section>
      ) : null}
    </div>
  );
}
