import { EventSearchDialog } from '@/components/molecules';
import { ArrowRight } from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { MainPageLayout } from '../../templates';
import { EventsTabs, type EventsTabValue } from './EventsTabs';
import { HomeHighlights } from './HomeHighlights';
import { LiveNowPanel } from './LiveNowPanel';
import { OrganizerSection } from './OrganizerSection';
import { SystemMessageAlerts } from './SystemMessageAlerts';
import { useHomeHighlights } from './useHomeHighlights';

const CONTAINER = 'mx-auto max-w-[1440px] px-4 md:px-8 lg:px-12';
const quickLinkClassName =
  'inline-flex cursor-pointer items-center gap-1 rounded-sm text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Landing (AC-04a): claim and LIVE events first, then upcoming events and
 * recent results, then the full event discovery (tabs, card/table/map views).
 */
export const HomePage: React.FC = () => {
  const { t } = useTranslation();
  const highlights = useHomeHighlights();
  const [activeTab, setActiveTab] = useState<EventsTabValue>('overview');

  return (
    <MainPageLayout t={t} pageName={t('Templates.Routes.Home')}>
      <SystemMessageAlerts />

      <section aria-labelledby="home-claim" className={CONTAINER}>
        <div className="grid grid-cols-1 gap-8 py-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:gap-12">
          <div className="space-y-5 md:space-y-6">
            <h1
              id="home-claim"
              className="text-[34px] leading-[1.05] font-bold tracking-tight text-balance md:text-5xl xl:text-[56px]"
            >
              {t('Pages.Home.Hero.Headline')}
            </h1>
            <p className="max-w-xl text-base text-ink-muted md:text-lg">
              {t('Pages.Home.Hero.Subtitle')}
            </p>
            <div className="max-w-xl">
              <EventSearchDialog trigger="field" />
            </div>
            <nav
              aria-label={t('Pages.Home.Hero.QuickLinks')}
              className="hidden flex-wrap gap-x-6 gap-y-2 md:flex"
            >
              <button
                type="button"
                className={quickLinkClassName}
                onClick={() => setActiveTab('upcoming')}
              >
                {t('Pages.Home.Hero.Calendar')}
                <ArrowRight aria-hidden className="size-3.5" />
              </button>
              <button
                type="button"
                className={quickLinkClassName}
                onClick={() => setActiveTab('recent')}
              >
                {t('Pages.Home.Hero.ResultsArchive')}
                <ArrowRight aria-hidden className="size-3.5" />
              </button>
              <a href="#organizers" className={quickLinkClassName}>
                {t('Pages.Home.Hero.ForOrganizers')}
                <ArrowRight aria-hidden className="size-3.5" />
              </a>
            </nav>
          </div>

          <LiveNowPanel
            live={highlights.live}
            next={highlights.upcoming[0]}
            loading={highlights.loading}
            t={t}
          />
        </div>
      </section>

      <section className={`${CONTAINER} pb-12 md:pb-16`}>
        <HomeHighlights
          upcoming={highlights.upcoming}
          recent={highlights.recent}
          loading={highlights.loading}
          onShowTab={setActiveTab}
          t={t}
        />
      </section>

      <section
        id="events"
        aria-labelledby="home-events-heading"
        className={`${CONTAINER} pb-12 md:pb-16`}
      >
        <h2
          id="home-events-heading"
          className="mb-5 text-[28px] leading-tight font-bold tracking-tight md:text-4xl"
        >
          {t('Pages.Home.Sections.Events')}
        </h2>
        <EventsTabs t={t} value={activeTab} onValueChange={setActiveTab} />
      </section>

      <OrganizerSection t={t} />
    </MainPageLayout>
  );
};
