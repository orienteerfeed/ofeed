import { Event } from '@/types/event';
import { useNavigate } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import { Tabs } from '../../components/molecules';
import { EventInfoView } from './EventInfoView';
import { EventResultsView, type ResultsViewMode } from './EventResultsView';
import { EventSplitsView } from './EventSplitsView';

interface EventDetailTabsProps {
  t: TFunction;
  event: Event;
  defaultTab?: string | undefined;
  /** Initial results mode, e.g. `favorites` from a deep link. */
  resultsViewMode?: ResultsViewMode | undefined;
}

export function EventDetailTabs({
  t,
  event,
  defaultTab = 'info',
  resultsViewMode,
}: EventDetailTabsProps) {
  const navigate = useNavigate();

  const handleTabChange = (tabValue: string) => {
    const newSearchParams = new URLSearchParams(window.location.search);
    newSearchParams.set('tab', tabValue);

    navigate({
      to: window.location.pathname,
      search: Object.fromEntries(newSearchParams),
      replace: true,
    });
  };

  // Same translated label on every width (no hardcoded mobile copies).
  const tabs = [
    { value: 'info', label: t('Pages.Event.Tabs.Info') },
    { value: 'results', label: t('Pages.Event.Tabs.Results') },
    { value: 'splits', label: t('Pages.Event.Tabs.Splits') },
  ];

  // Tabs content
  const tabContents = [
    <EventInfoView key="info" event={event} />,
    <EventResultsView
      key="results"
      t={t}
      event={event}
      {...(resultsViewMode ? { initialViewMode: resultsViewMode } : {})}
    />,
    <EventSplitsView key="splits" t={t} event={event} />,
  ];

  const currentTab = tabs.some(tab => tab.value === defaultTab)
    ? defaultTab
    : 'info';

  return (
    <Tabs
      tabs={tabs}
      value={currentTab}
      onValueChange={handleTabChange}
      className="space-y-4 sm:space-y-6"
      listClassName="flex h-auto w-full justify-start gap-6 overflow-x-auto overflow-y-hidden rounded-none bg-transparent p-0 shadow-[inset_0_-1px_0_var(--color-line)] sm:gap-8"
      triggerClassName="h-11 flex-none rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 focus-visible:border-ink focus-visible:text-ink focus-visible:ring-0 focus-visible:ring-offset-0 text-[15px] font-medium text-ink-muted hover:text-ink data-[state=active]:border-ink data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-ink data-[state=active]:shadow-none sm:text-base"
    >
      {tabContents}
    </Tabs>
  );
}
