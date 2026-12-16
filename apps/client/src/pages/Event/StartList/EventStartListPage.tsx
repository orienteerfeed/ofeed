import { useMutation, useQuery } from '@apollo/client/react';
import type { GenerateStartListInput } from '@repo/shared';
import { Link } from '@tanstack/react-router';
import { Lock, Printer, RefreshCw, Send, Shuffle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { Alert } from '@/components/organisms';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { NativeSelect } from '@/components/ui/native-select';
import { useEvent } from '@/hooks/useEvent';
import { useEventAccess } from '@/hooks/useEventAccess';
import { formatDateTime, getLocaleKey } from '@/lib/date';
import { EventManageLayout } from '@/templates/EventManageLayout';

import { ReportSheet } from '../Reports/ReportSheet';

import {
  GENERATE_START_LIST,
  LOCK_START_LIST,
  PUBLISH_START_LIST,
  REVALIDATE_START_LIST,
  START_LIST_REVISION,
  START_LIST_REVISIONS,
  START_LIST_SETUP,
  UPDATE_START_LIST,
  type RevisionVariables,
  type StartListRevision,
  type StartListSetup,
  type StartListSummary,
} from './start-list.gql';
import { buildOverview } from './start-list.overview';
import { classesDocument, intervalsDocument } from './start-list.report';
import { errorCode, swapChanges, type StartChange } from './start-list.utils';
import type { DropSlot } from './use-row-drag';
import { StartListDrawForm } from './StartListDrawForm';
import { StartListByClass } from './StartListByClass';
import { StartListEditDialog, type EditTarget } from './StartListEditDialog';
import { StartListFindings } from './StartListFindings';
import { StartListIntervals } from './StartListIntervals';
import { StartListTable } from './StartListTable';
import { StartListTimeline } from './StartListTimeline';

export interface EventStartListPageProps {
  eventId: string;
  /** Shown revision; the newest without one. */
  revision: number | undefined;
  onRevisionChange: (revision: number) => void;
}

type Confirm = 'publish' | 'lock';
type View = 'edit' | 'intervals' | 'classes';
type Printing = Exclude<View, 'edit'>;

const P = 'Pages.StartList';

/** Draw, check, adjust, publish and lock the start list. */
export function EventStartListPage({
  eventId,
  revision: wanted,
  onRevisionChange,
}: EventStartListPageProps) {
  const { t, i18n } = useTranslation();
  const localeKey = getLocaleKey(i18n.language);
  const { event } = useEvent(eventId);
  const access = useEventAccess(eventId);
  const timezone = event?.timezone || 'UTC';
  const canGenerate = access.can('startlist.generate');

  const list = useQuery<
    { startListRevisions: StartListSummary[] },
    { eventId: string }
  >(START_LIST_REVISIONS, {
    variables: { eventId },
    fetchPolicy: 'no-cache',
  });
  const setupQuery = useQuery<
    { startListSetup: StartListSetup },
    { eventId: string }
  >(START_LIST_SETUP, {
    variables: { eventId },
    skip: !canGenerate,
    fetchPolicy: 'no-cache',
  });
  const revisions = list.data?.startListRevisions ?? [];
  const number =
    revisions.find(item => item.revision === wanted)?.revision ??
    revisions[0]?.revision;
  const detail = useQuery<
    { startListRevision: StartListRevision },
    RevisionVariables
  >(START_LIST_REVISION, {
    variables: { eventId, revision: number ?? 0 },
    skip: number === undefined,
    fetchPolicy: 'no-cache',
  });
  const loaded = detail.data?.startListRevision;
  const current =
    loaded && loaded.summary.revision === number ? loaded : undefined;
  const setup = setupQuery.data?.startListSetup;
  const blocked = setup?.canPublish === false;
  const inForce = revisions.find(
    item => item.status === 'PUBLISHED' || item.status === 'LOCKED'
  );

  const [generate] = useMutation<
    { generateStartList: { summary: { revision: number } } },
    { input: GenerateStartListInput }
  >(GENERATE_START_LIST, { fetchPolicy: 'no-cache' });
  const [update] = useMutation<
    unknown,
    RevisionVariables & { contentHash: string; changes: StartChange[] }
  >(UPDATE_START_LIST, { fetchPolicy: 'no-cache' });
  const [revalidate] = useMutation<unknown, RevisionVariables>(
    REVALIDATE_START_LIST,
    { fetchPolicy: 'no-cache' }
  );
  const [publish] = useMutation<
    unknown,
    RevisionVariables & { contentHash: string; replaceLocked: boolean }
  >(PUBLISH_START_LIST, { fetchPolicy: 'no-cache' });
  const [lock] = useMutation<unknown, RevisionVariables>(LOCK_START_LIST, {
    fetchPolicy: 'no-cache',
  });

  const [drawing, setDrawing] = useState(false);
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [confirming, setConfirming] = useState<Confirm | null>(null);
  const [selectedClass, setSelectedClass] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<View>('edit');
  const [printing, setPrinting] = useState<{
    view: Printing;
    at: number;
  } | null>(null);

  const overview = useMemo(
    () =>
      current ? buildOverview(current, t(`${P}.Table.Unknown`)) : undefined,
    [current, t]
  );
  // The sheet is mounted only while printing; the browser prints it from there.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done, { once: true });
    const frame = window.requestAnimationFrame(() => window.print());
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const describe = (cause: unknown): string => {
    const message = cause instanceof Error ? cause.message : String(cause);
    const code = errorCode(cause);
    return code ? t(`${P}.Errors.${code}`, { defaultValue: message }) : message;
  };

  /** Runs one change, then reads again what the server has. */
  const run = async (
    operation: () => Promise<unknown>,
    done: string
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    let ok = false;
    try {
      await operation();
      setNotice(done);
      ok = true;
    } catch (cause) {
      setError(describe(cause));
    }
    try {
      // After a conflict too: the shown revision may be outdated.
      await Promise.all([
        list.refetch(),
        ...(number === undefined ? [] : [detail.refetch()]),
      ]);
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy(false);
    }
    return ok;
  };

  const draw = async (input: GenerateStartListInput) => {
    let created: number | undefined;
    const ok = await run(
      async () => {
        const result = await generate({ variables: { input } });
        created = result.data?.generateStartList.summary.revision;
      },
      t(`${P}.Notices.Drawn`)
    );
    if (!ok) return;
    setDrawing(false);
    setSelectedClass(null);
    if (created !== undefined) onRevisionChange(created);
  };
  const save = async (changes: StartChange[]) => {
    if (!current || number === undefined) return;
    const ok = await run(
      () =>
        update({
          variables: {
            eventId,
            revision: number,
            contentHash: current.contentHash,
            changes,
          },
        }),
      t(`${P}.Notices.Saved`)
    );
    if (ok) setEditing(null);
  };
  /** Drag and drop: two starts of one class swap their times. */
  const swap = (from: number, to: number) => {
    const a = current?.starts.find(item => item.competitorId === from);
    const b = current?.starts.find(item => item.competitorId === to);
    if (!a || !b || a.classId !== b.classId) return;
    setError(null);
    setNotice(null);
    void save(swapChanges(a, b));
  };
  /** Drag and drop: a start moves to a vacant slot, its old time becomes vacant. */
  const move = (from: number, slot: DropSlot) => {
    const start = current?.starts.find(item => item.competitorId === from);
    const vacancy = current?.vacancies.find(
      item =>
        item.classId === slot.classId && Date.parse(item.startTime) === slot.at
    );
    if (!start || !vacancy || start.classId !== slot.classId) return;
    setError(null);
    setNotice(null);
    void save([{ competitorId: from, startTime: vacancy.startTime }]);
  };
  const confirm = async () => {
    const action = confirming;
    setConfirming(null);
    if (!current || number === undefined || !action) return;
    const key = { eventId, revision: number };
    if (action === 'lock') {
      await run(() => lock({ variables: key }), t(`${P}.Notices.Locked`));
      return;
    }
    await run(
      () =>
        publish({
          variables: {
            ...key,
            contentHash: current.contentHash,
            replaceLocked: inForce?.status === 'LOCKED',
          },
        }),
      t(`${P}.Notices.Published`)
    );
  };

  const status = current?.summary.status;
  const editable = status === 'DRAFT' || status === 'VALIDATED';
  const canEdit = editable && access.can('startlist.modify') && !busy;
  const replacesLocked = inForce?.status === 'LOCKED';
  const canPublish =
    status === 'VALIDATED' &&
    access.can('startlist.publish') &&
    !blocked &&
    (!replacesLocked || access.can('startlist.lock'));
  const loadError = list.error ?? detail.error ?? setupQuery.error;

  return (
    <EventManageLayout eventId={eventId} active="startLists">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
            {t(`${P}.Title`)}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">{t(`${P}.Description`)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {access.can('reports.print') && inForce && (
            <Button asChild variant="outline">
              <Link
                to="/events/$eventId/manage/reports"
                params={{ eventId }}
                search={{ report: 'start-list' }}
              >
                <Printer aria-hidden="true" />
                {t(`${P}.PrintList`)}
              </Link>
            </Button>
          )}
          {canGenerate && !drawing && (
            <Button
              disabled={!setup?.canPublish || busy}
              onClick={() => {
                setError(null);
                setNotice(null);
                setDrawing(true);
              }}
            >
              <Shuffle aria-hidden="true" />
              {t(`${P}.NewDraw`)}
            </Button>
          )}
        </div>
      </header>

      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {t(`${P}.LoadFailed`, { message: describe(loadError) })}
        </p>
      )}
      {setup && blocked && (
        <Alert role="status" severity="info">
          {t(
            `${P}.Errors.${setup.blockedBy === 'NO_DATA_SOURCE' ? 'DATA_SOURCE_MISMATCH' : 'START_LIST_EXTERNAL'}`
          )}
        </Alert>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-md border border-line px-3 py-2 text-sm"
        >
          {notice}
        </p>
      )}
      {error && !drawing && !editing && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {drawing && setup && (
        <StartListDrawForm
          eventId={eventId}
          setup={setup}
          previous={current ?? null}
          timezone={timezone}
          busy={busy}
          error={error}
          onCancel={() => {
            setError(null);
            setDrawing(false);
          }}
          onDraw={input => void draw(input)}
        />
      )}

      {list.data && revisions.length === 0 && !drawing && !blocked && (
        <p role="status" className="text-sm text-ink-muted">
          {t(`${P}.Empty`)}
        </p>
      )}

      {number !== undefined && !drawing && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="start-list-revision">{t(`${P}.Revision`)}</Label>
            <NativeSelect
              id="start-list-revision"
              value={number}
              disabled={busy}
              onChange={change => {
                setError(null);
                setNotice(null);
                setSelectedClass(null);
                onRevisionChange(Number(change.target.value));
              }}
            >
              {revisions.map(item => (
                <option key={item.id} value={item.revision}>
                  {`${item.revision} · ${t(`${P}.Status.${item.status}`)} · ${formatDateTime(item.createdAt, localeKey)}`}
                </option>
              ))}
            </NativeSelect>
          </div>
          {current && (
            <div className="flex flex-wrap gap-2">
              {editable && access.can('startlist.modify') && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        revalidate({
                          variables: { eventId, revision: number },
                        }),
                      t(`${P}.Notices.Checked`)
                    )
                  }
                >
                  <RefreshCw aria-hidden="true" />
                  {t(`${P}.Revalidate`)}
                </Button>
              )}
              {canPublish && (
                <Button
                  disabled={busy}
                  onClick={() => setConfirming('publish')}
                >
                  <Send aria-hidden="true" />
                  {t(`${P}.Publish`)}
                </Button>
              )}
              {status === 'PUBLISHED' && access.can('startlist.lock') && (
                <Button disabled={busy} onClick={() => setConfirming('lock')}>
                  <Lock aria-hidden="true" />
                  {t(`${P}.Lock`)}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {current && !drawing && (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:grid-cols-4">
            {[
              [
                t(`${P}.Summary.Status`),
                <Badge key="status" variant="outline">
                  {t(`${P}.Status.${current.summary.status}`)}
                </Badge>,
              ],
              [t(`${P}.Summary.Starts`), current.summary.assignmentCount],
              [t(`${P}.Summary.Vacancies`), current.summary.vacancyCount],
              [t(`${P}.Summary.Seed`), current.summary.seed],
            ].map(([label, value]) => (
              <div key={String(label)} className="bg-background px-4 py-3">
                <dt className="text-xs font-semibold text-ink-muted">
                  {label}
                </dt>
                <dd className="truncate text-base font-bold text-ink">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {current.inputChanged && (
            <p
              role="status"
              className="rounded-md border border-warning/40 px-3 py-2 text-sm"
            >
              {t(`${P}.InputChanged`)}
            </p>
          )}
          <Tabs
            value={view}
            onValueChange={value =>
              setView(
                value === 'intervals' || value === 'classes' ? value : 'edit'
              )
            }
            className="space-y-4"
          >
            <TabsList aria-label={t(`${P}.Overview.Tabs.Label`)}>
              <TabsTrigger value="edit">
                {t(`${P}.Overview.Tabs.Edit`)}
              </TabsTrigger>
              <TabsTrigger value="intervals">
                {t(`${P}.Overview.Tabs.Intervals`)}
              </TabsTrigger>
              <TabsTrigger value="classes">
                {t(`${P}.Overview.Tabs.Classes`)}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="edit" className="space-y-4">
              {editable && <StartListFindings revision={current} />}
              <StartListTimeline
                revision={current}
                timezone={timezone}
                selectedClass={selectedClass}
                onSelectClass={classId =>
                  setSelectedClass(value =>
                    value === classId ? null : classId
                  )
                }
              />
              <StartListTable
                key={current.id}
                revision={current}
                timezone={timezone}
                selectedClass={selectedClass}
                onSelectClass={setSelectedClass}
                onSwap={canEdit ? swap : undefined}
                onMove={canEdit ? move : undefined}
                onEdit={
                  editable && access.can('startlist.modify') && !busy
                    ? target => {
                        setError(null);
                        setNotice(null);
                        setEditing(target);
                      }
                    : undefined
                }
              />
            </TabsContent>
            {overview && (
              <>
                <TabsContent value="intervals">
                  <StartListIntervals
                    groups={overview.intervals}
                    summary={overview.summary}
                    timezone={timezone}
                    onPrint={() =>
                      setPrinting({ view: 'intervals', at: Date.now() })
                    }
                  />
                </TabsContent>
                <TabsContent value="classes">
                  <StartListByClass
                    blocks={overview.classes}
                    summary={overview.summary}
                    timezone={timezone}
                    onSwap={canEdit ? swap : undefined}
                    onMove={canEdit ? move : undefined}
                    onPrint={() =>
                      setPrinting({ view: 'classes', at: Date.now() })
                    }
                  />
                </TabsContent>
              </>
            )}
          </Tabs>
        </>
      )}

      {printing && current && overview && (
        <div className="hidden print:block">
          <ReportSheet
            document={(printing.view === 'intervals'
              ? intervalsDocument
              : classesDocument)(overview, {
              t,
              timezone,
              revision: current.summary.revision,
              published:
                current.summary.status === 'PUBLISHED' ||
                current.summary.status === 'LOCKED',
            })}
            event={event}
            generatedAt={printing.at}
          />
        </div>
      )}

      {editing && current && (
        <StartListEditDialog
          key={editing.competitorId}
          target={editing}
          revision={current}
          timezone={timezone}
          busy={busy}
          error={error}
          onCancel={() => {
            setError(null);
            setEditing(null);
          }}
          onSave={changes => void save(changes)}
        />
      )}
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={open => !open && setConfirming(null)}
        title={t(
          `${P}.Confirm.${confirming === 'lock' ? 'LockTitle' : 'PublishTitle'}`
        )}
        description={
          confirming === 'lock'
            ? t(`${P}.Confirm.Lock`)
            : [
                t(`${P}.Confirm.Publish`, {
                  starts: current?.summary.assignmentCount ?? 0,
                  vacant: current?.summary.vacancyCount ?? 0,
                }),
                replacesLocked ? t(`${P}.Confirm.ReplaceLocked`) : '',
              ]
                .filter(Boolean)
                .join(' ')
        }
        confirmText={t(`${P}.${confirming === 'lock' ? 'Lock' : 'Publish'}`)}
        cancelText={t(`${P}.Cancel`)}
        variant={replacesLocked ? 'destructive' : 'default'}
        onConfirm={() => void confirm()}
      />
    </EventManageLayout>
  );
}
