import { useQuery } from '@apollo/client/react';
import { Link } from '@tanstack/react-router';
import {
  CalendarClock,
  ChevronRight,
  CircleCheck,
  Circle,
  TriangleAlert,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useEvent } from '@/hooks/useEvent';
import { useEventManageViewer } from '@/hooks/useEventManageViewer';
import { visibleManageItems } from '@/lib/event-manage-nav';
import { cn } from '@/lib/utils';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { EventManageLayout } from '@/templates/EventManageLayout';

import {
  buildTimeline,
  daysUntil,
  EVENT_OVERVIEW,
  EVENT_TASK_PHASES,
  isOverdue,
  taskTarget,
  type EventOverview,
  type EventOverviewData,
  type EventTask,
  type TaskTarget,
} from './event-overview';

/** First page of the event management: navigation, checklist and dates. */
export function EventOverviewPage({ eventId }: { eventId: string }) {
  const { t, i18n } = useTranslation();
  const { event } = useEvent(eventId);
  const viewer = useEventManageViewer(eventId, event?.authorId);
  const { data, loading, error } = useQuery<EventOverviewData>(EVENT_OVERVIEW, {
    variables: { eventId },
    fetchPolicy: 'cache-and-network',
  });
  const overview = data?.eventOverview;
  const start = overview?.milestones.find(item => item.key === 'EVENT_START');
  const sections = visibleManageItems(eventId, viewer).filter(
    item => item.section !== 'overview' && !item.nested
  );

  return (
    <EventManageLayout eventId={eventId} active="overview">
      <header>
        <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
          {t('Pages.Manage.Overview.Title')}
        </h1>
        {overview && start && (
          <p className="mt-1 text-sm text-ink-muted">
            {t('Pages.Manage.Overview.Start', {
              date: new Intl.DateTimeFormat(i18n.language, {
                timeZone: overview.timezone,
                dateStyle: 'full',
                timeStyle: 'short',
              }).format(new Date(start.at)),
              relative: new Intl.RelativeTimeFormat(i18n.language, {
                numeric: 'auto',
              }).format(
                daysUntil(
                  new Date(start.at),
                  new Date(overview.generatedAt),
                  overview.timezone
                ),
                'day'
              ),
            })}
          </p>
        )}
      </header>

      <section aria-labelledby="overview-sections">
        <h2 id="overview-sections" className="sr-only">
          {t('Pages.Manage.Overview.Sections')}
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {sections.map(item => {
            const Icon = item.icon;
            return (
              <li key={item.section}>
                <Link
                  to={item.target.to}
                  params={item.target.params}
                  {...(item.search ? { search: item.search } : {})}
                  className="flex h-full items-center gap-2.5 rounded-xl border border-line bg-raised p-3.5 text-sm font-semibold text-ink hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon
                    aria-hidden="true"
                    className="size-5 shrink-0 text-ink-muted"
                  />
                  {t(item.labelKey)}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {error && <ApiErrorAlert error={error} />}
      {overview ? (
        <div className="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
          <Checklist
            overview={overview}
            target={task => taskTarget(task.key, eventId, viewer)}
          />
          <Timeline overview={overview} />
        </div>
      ) : (
        loading && <SectionLoading label={t('Pages.Organizer.Loading')} />
      )}
    </EventManageLayout>
  );
}

function useDay(timeZone: string) {
  const { i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language, {
    timeZone,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  });
  return (date: Date) => format.format(date);
}

/** Deadline of a task; the device check is due at a time, not on a day. */
function useDue(timeZone: string) {
  const { i18n } = useTranslation();
  const day = useDay(timeZone);
  const dateTime = new Intl.DateTimeFormat(i18n.language, {
    timeZone,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (key: EventTask['key'], date: Date) =>
    key === 'DEVICES' ? dateTime.format(date) : day(date);
}

function Checklist({
  overview,
  target,
}: {
  overview: EventOverview;
  target: (task: EventTask) => TaskTarget | null;
}) {
  const { t } = useTranslation();
  const required = overview.tasks.filter(task => !task.optional);
  const done = required.filter(task => task.done).length;
  const now = new Date(overview.generatedAt);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <CardTitle>
          <h2>{t('Pages.Manage.Overview.Checklist')}</h2>
        </CardTitle>
        <div className="space-y-1.5">
          <p className="text-sm text-ink-muted">
            {t('Pages.Manage.Overview.Progress', {
              done,
              total: required.length,
            })}
          </p>
          <div
            role="progressbar"
            aria-label={t('Pages.Manage.Overview.Checklist')}
            aria-valuemin={0}
            aria-valuemax={required.length}
            aria-valuenow={done}
            className="h-2 overflow-hidden rounded-full bg-sunk"
          >
            <div
              className="h-full rounded-full bg-success"
              style={{ width: `${(done / required.length) * 100}%` }}
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {EVENT_TASK_PHASES.map(phase => {
          const tasks = overview.tasks.filter(task => task.phase === phase);
          if (tasks.length === 0) return null;
          return (
            <section key={phase} aria-labelledby={`phase-${phase}`}>
              <h3
                id={`phase-${phase}`}
                className="text-xs font-semibold tracking-wide text-ink-muted uppercase"
              >
                {t(`Pages.Manage.Overview.Phase.${phase}`)}
              </h3>
              <ul className="mt-1 divide-y divide-line">
                {tasks.map(task => (
                  <ChecklistItem
                    key={task.key}
                    task={task}
                    overdue={isOverdue(task, now)}
                    target={target(task)}
                    timezone={overview.timezone}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}

function ChecklistItem({
  task,
  overdue,
  target,
  timezone,
}: {
  task: EventTask;
  overdue: boolean;
  target: TaskTarget | null;
  timezone: string;
}) {
  const { t } = useTranslation();
  const due = useDue(timezone);
  const Icon = task.done ? CircleCheck : overdue ? TriangleAlert : Circle;
  const state = task.done ? 'Done' : overdue ? 'Overdue' : 'Open';
  const notes = [
    task.total !== null && task.completed !== null && task.total > 0
      ? `${task.completed}/${task.total}`
      : null,
    !task.done && task.optional ? t('Pages.Manage.Overview.Optional') : null,
    !task.done && task.dueAt
      ? t('Pages.Manage.Overview.Due', {
          date: due(task.key, new Date(task.dueAt)),
        })
      : null,
  ].filter(note => note !== null);

  const content = (
    <>
      <Icon
        role="img"
        aria-label={t(`Pages.Manage.Overview.State.${state}`)}
        className={cn(
          'mt-0.5 size-5 shrink-0 text-ink-muted',
          task.done && 'text-success',
          overdue && 'text-warning'
        )}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block text-sm font-semibold text-ink',
            task.done && 'font-medium text-ink-muted'
          )}
        >
          {t(`Pages.Manage.Overview.Task.${task.key}.Title`)}
        </span>
        {!task.done && (
          <span className="block text-sm text-ink-muted">
            {task.key === 'START_LIST' && task.external
              ? t('Pages.Manage.Overview.Task.START_LIST.HintExternal')
              : task.key === 'DEVICES' && task.total === 0
                ? t('Pages.Manage.Overview.Task.DEVICES.HintNone')
                : t(`Pages.Manage.Overview.Task.${task.key}.Hint`)}
          </span>
        )}
        {notes.length > 0 && (
          <span
            className={cn(
              'block text-xs text-ink-muted tabular-nums',
              overdue && 'font-semibold text-warning'
            )}
          >
            {notes.join(' · ')}
          </span>
        )}
      </span>
      {target && (
        <ChevronRight
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-ink-muted"
        />
      )}
    </>
  );

  const row = 'flex items-start gap-3 py-2.5';
  return (
    <li>
      {target ? (
        <Link
          to={target.to}
          params={target.params}
          {...(target.search ? { search: target.search } : {})}
          className={cn(
            row,
            '-mx-2 rounded-md px-2 hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          )}
        >
          {content}
        </Link>
      ) : (
        <div className={row}>{content}</div>
      )}
    </li>
  );
}

function Timeline({ overview }: { overview: EventOverview }) {
  const { t, i18n } = useTranslation();
  const day = useDay(overview.timezone);
  const due = useDue(overview.timezone);
  const now = new Date(overview.generatedAt);
  const dateTime = new Intl.DateTimeFormat(i18n.language, {
    timeZone: overview.timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('Pages.Manage.Overview.Timeline')}</h2>
        </CardTitle>
        <p className="text-sm text-ink-muted">
          {t('Pages.Manage.Overview.TimelineNote')}
        </p>
      </CardHeader>
      <CardContent>
        <ol className="ml-2 space-y-5 border-l border-line">
          {buildTimeline(overview, now).map(item => {
            if (item.type === 'now')
              return (
                <TimelineRow
                  key="now"
                  dot="bg-success ring-4 ring-sunk"
                  current
                >
                  <p className="text-sm font-bold text-ink">
                    {t('Pages.Manage.Overview.Today')}
                  </p>
                  <p className="text-xs text-ink-muted">{day(item.at)}</p>
                </TimelineRow>
              );
            if (item.type === 'milestone')
              return (
                <TimelineRow key={item.milestone.key} dot="bg-ink">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
                    <CalendarClock aria-hidden="true" className="size-4" />
                    {t(`Pages.Manage.Overview.Milestone.${item.milestone.key}`)}
                  </p>
                  <p className="text-xs text-ink-muted">
                    <time dateTime={item.at.toISOString()}>
                      {dateTime.format(item.at)}
                    </time>
                  </p>
                </TimelineRow>
              );
            const overdue = isOverdue(item.task, now);
            return (
              <TimelineRow
                key={item.task.key}
                dot={overdue ? 'bg-warning' : 'border-2 border-line bg-raised'}
              >
                <p className="text-sm text-ink">
                  {t(`Pages.Manage.Overview.Task.${item.task.key}.Title`)}
                </p>
                <p
                  className={cn(
                    'text-xs text-ink-muted',
                    overdue && 'font-semibold text-warning'
                  )}
                >
                  {t(
                    overdue
                      ? 'Pages.Manage.Overview.OverdueSince'
                      : 'Pages.Manage.Overview.Due',
                    { date: due(item.task.key, item.at) }
                  )}
                </p>
              </TimelineRow>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

function TimelineRow({
  dot,
  current,
  children,
}: {
  dot: string;
  current?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="relative pl-5" aria-current={current ? 'date' : undefined}>
      <span
        aria-hidden="true"
        className={cn('absolute top-1 -left-[6.5px] size-3 rounded-full', dot)}
      />
      {children}
    </li>
  );
}
