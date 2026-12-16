import { Link } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useEvent } from '@/hooks/useEvent';
import { useEventManageViewer } from '@/hooks/useEventManageViewer';
import {
  visibleManageItems,
  type EventManageSection,
} from '@/lib/event-manage-nav';
import { cn } from '@/lib/utils';

import { MainPageLayout } from './MainPageLayout';

export interface EventManageLayoutProps {
  eventId: string;
  active: EventManageSection;
  children: ReactNode;
}

/**
 * Private zone of one event for its team: section navigation on the left (a
 * scrolling row on small screens) and the page content. Design: `D · Event Management`.
 * The navigation hides what the user cannot open; the server still decides.
 */
export function EventManageLayout({
  eventId,
  active,
  children,
}: EventManageLayoutProps) {
  const { t } = useTranslation();
  const { event } = useEvent(eventId);
  const viewer = useEventManageViewer(eventId, event?.authorId);
  const visible = visibleManageItems(eventId, viewer);

  // On small screens the row scrolls: start where the reader is.
  const list = useRef<HTMLUListElement>(null);
  const shown = visible.length;
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>(
      '[aria-current="page"]'
    );
    if (list.current && current) {
      list.current.scrollLeft =
        current.getBoundingClientRect().left -
        list.current.getBoundingClientRect().left +
        list.current.scrollLeft -
        16;
    }
  }, [active, shown]);

  return (
    <MainPageLayout t={t}>
      <div className="flex flex-col md:flex-row md:items-stretch">
        <aside className="border-b border-line md:min-h-[calc(100vh-4rem)] md:w-60 md:shrink-0 md:border-r md:border-b-0 md:px-4 md:py-6">
          <div className="px-4 pt-4 md:px-0 md:pt-0 md:pb-3.5">
            <Link
              to="/events/$eventId"
              params={{ eventId }}
              search={{ tab: 'info' }}
              className="flex items-center gap-1.5 text-[15px] font-bold text-ink hover:underline"
            >
              <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
              <span className="truncate">
                {event?.name ?? t('Pages.Manage.Event')}
              </span>
            </Link>
            {event?.organizer && (
              <p className="truncate text-xs text-ink-muted">
                {event.organizer}
              </p>
            )}
          </div>
          <nav aria-label={t('Pages.Manage.Navigation')}>
            <ul
              ref={list}
              className="flex gap-1 overflow-x-auto px-3 py-2 md:flex-col md:gap-0.5 md:overflow-visible md:p-0"
            >
              {visible.map(item => {
                const Icon = item.icon;
                const current = item.section === active;
                return (
                  <li key={item.section} className="shrink-0">
                    <Link
                      to={item.target.to}
                      params={item.target.params}
                      {...(item.search ? { search: item.search } : {})}
                      aria-current={current ? 'page' : undefined}
                      className={cn(
                        'flex h-[38px] items-center gap-2.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-ink-muted hover:bg-sunk hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        item.nested && 'md:ml-4',
                        current && 'bg-sunk font-semibold text-ink'
                      )}
                    >
                      <Icon aria-hidden="true" className="size-[17px]" />
                      {t(item.labelKey)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </aside>
        <div className="min-w-0 flex-1 space-y-6 px-4 py-6 md:px-8">
          {children}
        </div>
      </div>
    </MainPageLayout>
  );
}
