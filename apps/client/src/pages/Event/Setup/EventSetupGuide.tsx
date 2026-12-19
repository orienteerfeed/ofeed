import { useQuery } from '@apollo/client/react';
import type { TFunction } from 'i18next';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  Circle,
  Clock,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useEvent } from '@/hooks/useEvent';
import { useEventManageViewer } from '@/hooks/useEventManageViewer';
import PATHNAMES from '@/lib/paths/pathnames';
import { cn } from '@/lib/utils';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { EventDataSourceExplanation } from '@/pages/Event/Settings/data-source/EventDataSourceExplanation';
import { EventSourceConnectionStatus } from '@/pages/Event/Settings/data-source/EventSourceConnectionStatus';
import { EventManageLayout } from '@/templates/EventManageLayout';
import type { EventDataSourceValue } from '@repo/shared';

import {
  EVENT_OVERVIEW,
  taskTarget,
  type EventOverviewData,
} from '../Overview/event-overview';
import {
  firstOpenStep,
  setupSteps,
  type SetupStep,
  type SetupStepId,
} from './event-setup-steps';

const K = 'Pages.Manage.Setup';

function stepTitle(t: TFunction, step: SetupStep): string {
  return step.id === 'INTRO'
    ? String(t(`${K}.Intro.Title`))
    : String(t(`Pages.Manage.Overview.Task.${step.id}.Title`));
}

/**
 * Optional guided setup. It can be left at any time; progress is derived from
 * the event's data (the overview tasks), so nothing is stored and opening it
 * again resumes at the first open step.
 */
export function EventSetupGuide({
  eventId,
  step: requested,
}: {
  eventId: string;
  step: SetupStepId | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { event } = useEvent(eventId);
  const viewer = useEventManageViewer(eventId, event?.authorId);
  const heading = useRef<HTMLHeadingElement>(null);
  const { data, loading, error } = useQuery<EventOverviewData>(EVENT_OVERVIEW, {
    variables: { eventId },
    fetchPolicy: 'cache-and-network',
  });
  const overview = data?.eventOverview;
  const source: EventDataSourceValue | null = event?.dataSource ?? null;
  const steps = overview ? setupSteps(source, overview) : [];
  const requestedIndex = steps.findIndex(item => item.id === requested);
  const index = requestedIndex >= 0 ? requestedIndex : firstOpenStep(steps);
  const current = steps[index];

  useEffect(() => {
    if (requested) heading.current?.focus();
  }, [requested]);

  const go = (target: number) => {
    const next = steps[target];
    if (!next) return;
    void navigate({
      to: PATHNAMES.eventSetup(eventId).to,
      params: { eventId },
      search: { step: next.id },
      replace: true,
    });
  };

  const target =
    current?.task && current.id !== 'INTRO'
      ? taskTarget(current.task.key, eventId, viewer)
      : null;

  return (
    <EventManageLayout eventId={eventId} active="overview">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
            {t(`${K}.Title`)}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">{t(`${K}.Description`)}</p>
        </div>
        <Link
          {...PATHNAMES.eventManage(eventId)}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {t(`${K}.Leave`)}
        </Link>
      </header>

      {error && <ApiErrorAlert error={error} />}
      {!overview || !current ? (
        loading && <SectionLoading label={t('Pages.Organizer.Loading')} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <nav aria-label={t(`${K}.Steps`)}>
            <ol className="space-y-1">
              {steps.map((item, position) => {
                const done = item.task?.done ?? position < index;
                const waiting = item.task?.awaitingExternal && !done;
                const Icon = done ? CircleCheck : waiting ? Clock : Circle;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={position === index ? 'step' : undefined}
                      onClick={() => go(position)}
                      className={cn(
                        'flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        position === index && 'bg-sunk font-semibold'
                      )}
                    >
                      <Icon
                        role="img"
                        aria-label={t(
                          `Pages.Manage.Overview.State.${done ? 'Done' : waiting ? 'Waiting' : 'Open'}`
                        )}
                        className={cn(
                          'mt-0.5 size-4 shrink-0 text-ink-muted',
                          done && 'text-success'
                        )}
                      />
                      <span className="min-w-0">{stepTitle(t, item)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <Card>
            <CardHeader>
              <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
                {t(`${K}.Position`, {
                  current: index + 1,
                  total: steps.length,
                })}
              </p>
              <CardTitle>
                <h2 ref={heading} tabIndex={-1} className="outline-none">
                  {stepTitle(t, current)}
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {current.id === 'INTRO' && source ? (
                <EventDataSourceExplanation source={source} />
              ) : current.task ? (
                <>
                  <p className="text-sm text-ink-muted">
                    {t(`Pages.Manage.Overview.Task.${current.task.key}.Hint`)}
                  </p>
                  <p
                    role="status"
                    className={cn(
                      'text-sm font-medium',
                      current.task.done ? 'text-success' : 'text-ink'
                    )}
                  >
                    {current.task.done
                      ? t(`${K}.State.Done`)
                      : current.task.awaitingExternal
                        ? t(`${K}.State.Waiting`)
                        : current.task.optional
                          ? t(`${K}.State.Optional`)
                          : t(`${K}.State.Open`)}
                  </p>
                  {(current.id === 'CONNECTION' ||
                    current.id === 'FIRST_TRANSFER' ||
                    current.id === 'ORIS_SYNC') && (
                    <EventSourceConnectionStatus eventId={eventId} />
                  )}
                  {target ? (
                    <Button asChild variant="outline">
                      <Link
                        to={target.to}
                        params={target.params}
                        {...(target.search ? { search: target.search } : {})}
                      >
                        {t(`${K}.Open`)}
                      </Link>
                    </Button>
                  ) : (
                    <p className="text-sm text-ink-muted">
                      {t(`${K}.NoAccess`)}
                    </p>
                  )}
                </>
              ) : null}

              <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-4">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={index === 0}
                  onClick={() => go(index - 1)}
                >
                  <ArrowLeft aria-hidden className="size-4" />
                  {t(`${K}.Previous`)}
                </Button>
                {index < steps.length - 1 ? (
                  <Button type="button" onClick={() => go(index + 1)}>
                    {t(`${K}.Next`)}
                    <ArrowRight aria-hidden className="size-4" />
                  </Button>
                ) : (
                  <Button asChild>
                    <Link {...PATHNAMES.eventManage(eventId)}>
                      {t(`${K}.Finish`)}
                    </Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </EventManageLayout>
  );
}
