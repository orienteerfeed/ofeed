import { TFunction } from 'i18next';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Tabs } from '../../components/molecules';
import { EventList } from './EventList';
import { EventsOverview } from './EventsOverview';

export type EventsTabValue = 'overview' | 'upcoming' | 'recent' | 'all';

interface EventTabsProps {
  t: TFunction;
  /** Controlled tab (landing quick links); uncontrolled when omitted. */
  value?: EventsTabValue;
  onValueChange?: (value: EventsTabValue) => void;
}

const isEventsTabValue = (value: string): value is EventsTabValue =>
  value === 'overview' ||
  value === 'upcoming' ||
  value === 'recent' ||
  value === 'all';

export const EventsTabs: React.FC<EventTabsProps> = ({
  t,
  value,
  onValueChange,
}) => {
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const [internalTab, setInternalTab] = useState<EventsTabValue>('overview');
  const activeTab = value ?? internalTab;

  const tabs = [
    { value: 'overview', label: t('Pages.Event.Tabs.Overview') },
    { value: 'upcoming', label: t('Pages.Event.Tabs.Upcoming') },
    { value: 'recent', label: t('Pages.Event.Tabs.Recent') },
    { value: 'all', label: t('Pages.Event.Tabs.All') },
  ];

  const scrollToTabs = useCallback(() => {
    setTimeout(() => {
      if (tabsContainerRef.current) {
        const navbar = document.querySelector('header');
        const navbarHeight = navbar?.getBoundingClientRect().height || 64;
        const tabsOffset = 8;

        const tabsRect = tabsContainerRef.current.getBoundingClientRect();
        const currentScroll =
          window.pageYOffset || document.documentElement.scrollTop;
        const targetPosition =
          currentScroll + tabsRect.top - navbarHeight - tabsOffset;

        const positionDiff = Math.abs(currentScroll - targetPosition);

        if (positionDiff > 20) {
          window.scrollTo({
            top: Math.max(0, targetPosition),
            behavior: 'smooth',
          });
        }
      }
    }, 50);
  }, []);

  // Scroll to the tabs when a landing quick link switches the tab.
  const previousValueRef = useRef(value);
  useEffect(() => {
    if (value !== undefined && value !== previousValueRef.current) {
      scrollToTabs();
    }
    previousValueRef.current = value;
  }, [scrollToTabs, value]);

  const handleValueChange = useCallback(
    (newValue: string) => {
      if (!isEventsTabValue(newValue)) return;
      setInternalTab(newValue);
      previousValueRef.current = newValue;
      onValueChange?.(newValue);
      scrollToTabs();
    },
    [onValueChange, scrollToTabs]
  );

  return (
    <div ref={tabsContainerRef}>
      <Tabs
        value={activeTab}
        onValueChange={handleValueChange}
        tabs={tabs}
        className="space-y-6"
        listClassName="sticky top-16 z-40 md:top-18 flex w-full justify-start overflow-x-auto sm:w-auto"
        triggerClassName="flex-1 sm:flex-none"
        contentClassName="space-y-4"
      >
        <EventsOverview t={t} onTabChange={handleValueChange} />
        <EventList t={t} filter="upcoming" />
        <EventList t={t} filter="recent" />
        <EventList t={t} filter="all" />
      </Tabs>
    </div>
  );
};
