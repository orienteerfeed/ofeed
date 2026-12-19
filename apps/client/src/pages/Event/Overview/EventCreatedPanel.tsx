import { Button } from '@/components/ui/button';
import PATHNAMES from '@/lib/paths/pathnames';
import type { EventDataSourceValue } from '@repo/shared';
import { Link } from '@tanstack/react-router';
import { CircleCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

const K = 'Pages.Manage.Overview.Created';

/**
 * Shown once after the creation wizard. Not a modal: the organizer can ignore
 * it and use the administration right away.
 */
export function EventCreatedPanel({
  eventId,
  source,
}: {
  eventId: string;
  source: EventDataSourceValue | null;
}) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const system = source
    ? t(`Pages.Event.Settings.DataSource.Source.${source}`)
    : null;

  return (
    <section
      aria-labelledby="event-created-title"
      className="flex flex-col gap-4 rounded-xl border border-line border-l-[3px] border-l-success bg-raised p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-3">
        <CircleCheck
          aria-hidden
          className="mt-0.5 size-6 shrink-0 text-success"
        />
        <div>
          <h2
            id="event-created-title"
            ref={heading}
            tabIndex={-1}
            className="text-lg font-semibold outline-none"
          >
            {t(`${K}.Title`)}
          </h2>
          <p className="text-sm text-ink-muted">
            {system ? t(`${K}.Body`, { system }) : t(`${K}.BodyNoSource`)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link {...PATHNAMES.eventSetup(eventId)}>{t(`${K}.Guide`)}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link {...PATHNAMES.eventManage(eventId)} search={{}}>
            {t(`${K}.Administration`)}
          </Link>
        </Button>
      </div>
    </section>
  );
}
