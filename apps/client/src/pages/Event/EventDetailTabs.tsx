import { Event } from '@/types/event';
import { useNavigate } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import { Info, TrendingUp, Trophy } from 'lucide-react';
import { Tabs } from '../../components/molecules';
import { EventInfoView } from './EventInfoView';
import { EventResultsView } from './EventResultsView';
import { EventSplitsView } from './EventSplitsView';

interface EventDetailTabsProps {
  t: TFunction;
  event: Event;
  defaultTab?: string | undefined;
}

export function EventDetailTabs({
  t,
  event,
  defaultTab = 'info',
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

  // Tabs definition
  const tabs = [
    {
      value: 'info',
      label: (
        <div className="flex items-center gap-2 justify-center">
          <Info className="w-4 h-4 flex-shrink-0" />
          <span className="hidden sm:inline">{t('Pages.Event.Tabs.Info')}</span>
          <span className="sm:hidden">Info</span>
        </div>
      ),
    },
    {
      value: 'results',
      label: (
        <div className="flex items-center gap-2 justify-center">
          <Trophy className="w-4 h-4 flex-shrink-0" />
          <span className="hidden sm:inline">
            {t('Pages.Event.Tabs.Results')}
          </span>
          <span className="sm:hidden">Results</span>
        </div>
      ),
    },
    {
      value: 'splits',
      label: (
        <div className="flex items-center gap-2 justify-center">
          <TrendingUp className="w-4 h-4 flex-shrink-0" />
          <span className="hidden sm:inline">
            {t('Pages.Event.Tabs.Splits')}
          </span>
          <span className="sm:hidden">Splits</span>
        </div>
      ),
    },
  ];

  // Tabs content
  const tabContents = [
    <EventInfoView key="info" event={event} />,
    <EventResultsView key="results" t={t} event={event} />,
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
      className="space-y-6"
      listClassName="mx-auto grid w-full max-w-2xl grid-cols-3"
      triggerClassName="gap-2"
    >
      {tabContents}
    </Tabs>
  );
}
