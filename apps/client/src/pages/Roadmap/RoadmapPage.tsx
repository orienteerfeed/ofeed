import { ReportTrigger } from '@/components/molecules/ReportTrigger';
import { RoadmapBoard } from '@/components/organisms/RoadmapBoard';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useRoadmap } from '@/hooks/useRoadmap';
import { formatRelativeTime } from '@/lib/feedback/format';
import { externalLinks } from '@/lib/paths/externalLinks';
import { CircleAlert, ExternalLink, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MainPageLayout } from '../../templates/MainPageLayout';

const eyebrowClass =
  'text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted';

export const RoadmapPage = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { data, columns, isPending, isError, refetch, isFetching } =
    useRoadmap();
  const milestonesUrl = `${externalLinks.github}/milestones`;

  return (
    <MainPageLayout t={t}>
      <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-8 md:px-8 md:pt-14 lg:px-12">
        <header className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className={eyebrowClass}>{t('Pages.Roadmap.Eyebrow')}</p>
            <h1 className="mt-2 text-[32px] font-bold leading-tight tracking-[-0.03em] text-ink md:text-[44px]">
              {t('Pages.Roadmap.Title')}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
              {t('Pages.Roadmap.Lead')}
            </p>
            {data ? (
              <p
                data-testid="roadmap-fetched"
                className="mt-3 flex items-center gap-1.5 text-xs text-ink-muted"
              >
                <RefreshCw aria-hidden className="size-3" />
                {t('Pages.Roadmap.Fetched', {
                  when: formatRelativeTime(data.fetchedAt, new Date(), locale),
                })}
              </p>
            ) : null}
          </div>
          <div className="hidden flex-wrap items-center gap-3 md:flex">
            <ReportTrigger type="bug" variant="default" size="lg">
              {t('Pages.Roadmap.Actions.Report')}
            </ReportTrigger>
            <ReportTrigger type="feature" variant="outline" size="lg">
              {t('Pages.Roadmap.Actions.Suggest')}
            </ReportTrigger>
            <Button asChild variant="ghost" size="lg">
              <a href={milestonesUrl} target="_blank" rel="noopener noreferrer">
                {t('Pages.Roadmap.Actions.GitHub')}
              </a>
            </Button>
          </div>
        </header>

        {data?.stale ? (
          <Alert
            role="status"
            data-testid="roadmap-stale"
            className="mt-6 border-line bg-surface"
          >
            <CircleAlert aria-hidden className="size-4" />
            <AlertTitle>{t('Pages.Roadmap.Stale.Title')}</AlertTitle>
            <AlertDescription>
              {t('Pages.Roadmap.Stale.Text')}{' '}
              <a
                href={milestonesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-4"
              >
                {t('Pages.Roadmap.Stale.Link')}
              </a>
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="mt-8">
          {isError ? (
            <Alert variant="destructive" data-testid="roadmap-error">
              <CircleAlert aria-hidden className="size-4" />
              <AlertTitle>{t('Pages.Roadmap.Error.Title')}</AlertTitle>
              <AlertDescription>
                <p>{t('Pages.Roadmap.Error.Text')}</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isFetching}
                    onClick={() => void refetch()}
                  >
                    {t('Pages.Roadmap.Error.Retry')}
                  </Button>
                  <a
                    href={milestonesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-4"
                  >
                    {t('Pages.Roadmap.Error.OpenGitHub')}
                    <ExternalLink aria-hidden className="size-3.5" />
                  </a>
                </div>
              </AlertDescription>
            </Alert>
          ) : (
            <RoadmapBoard columns={isPending ? null : columns} />
          )}
        </div>
      </div>

      <section className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-8 md:flex-row md:items-center md:justify-between md:px-8 lg:px-12">
          <div>
            <h2 className="text-xl font-bold tracking-[-0.02em] text-ink md:text-2xl">
              {t('Pages.Roadmap.Cta.Title')}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              {t('Pages.Roadmap.Cta.Text')}
            </p>
          </div>
          <div className="grid gap-2 md:flex md:gap-3">
            <ReportTrigger type="bug" variant="default" size="lg">
              {t('Pages.Roadmap.Cta.Report')}
            </ReportTrigger>
            <ReportTrigger
              type="contact"
              variant="outline"
              size="lg"
              className="hidden md:inline-flex"
            >
              {t('Pages.Roadmap.Cta.Contact')}
            </ReportTrigger>
          </div>
        </div>
      </section>
    </MainPageLayout>
  );
};
