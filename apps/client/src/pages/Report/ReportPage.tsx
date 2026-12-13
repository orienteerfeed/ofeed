import { FeedbackForm } from '@/components/organisms/FeedbackForm';
import { PATHNAMES } from '@/lib/paths/pathnames';
import type { FeedbackScreen, FeedbackType } from '@repo/shared';
import { Link } from '@tanstack/react-router';
import {
  BookOpen,
  Map,
  Send,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MainPageLayout } from '../../templates/MainPageLayout';
import { buildLocalizedDocsUrl } from '@/lib/paths/externalLinks';

export interface ReportPageProps {
  /** Static screen label the visitor came from. */
  from?: FeedbackScreen | undefined;
  type?: FeedbackType | undefined;
}

const eyebrowClass =
  'text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted';

export const ReportPage = ({ from, type }: ReportPageProps) => {
  const { t, i18n } = useTranslation();
  const docsUrl = buildLocalizedDocsUrl(i18n.resolvedLanguage ?? i18n.language);
  const route = from ?? 'report';

  const infoItems: ReadonlyArray<{
    key: 'Where' | 'Roadmap' | 'Docs' | 'Privacy';
    icon: LucideIcon;
    href?: string;
    internal?: boolean;
  }> = [
    { key: 'Where', icon: Send },
    { key: 'Roadmap', icon: Map, internal: true },
    { key: 'Docs', icon: BookOpen, href: docsUrl },
    { key: 'Privacy', icon: ShieldCheck },
  ];

  return (
    <MainPageLayout t={t}>
      <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-8 md:px-8 md:py-14 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:gap-16 lg:px-12">
        <div>
          <p className={eyebrowClass}>{t('Pages.Report.Eyebrow')}</p>
          <h1 className="mt-2 text-[32px] font-bold leading-tight tracking-[-0.03em] text-ink md:text-[44px]">
            {t('Pages.Report.Title.Page')}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            {t('Pages.Report.Lead')}
          </p>
          <ul className="mt-8 hidden divide-y divide-line border-y border-line lg:block">
            {infoItems.map(({ key, icon: Icon, href, internal }) => {
              const title = (
                <span className="text-[15px] font-semibold text-ink">
                  {t(`Pages.Report.Info.${key}.Title`)}
                </span>
              );
              return (
                <li key={key} className="flex gap-3 py-4">
                  <Icon
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-ink"
                  />
                  <div>
                    {internal ? (
                      <Link
                        {...PATHNAMES.roadmap()}
                        className="underline-offset-4 hover:underline"
                      >
                        {title}
                      </Link>
                    ) : href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline-offset-4 hover:underline"
                      >
                        {title}
                      </a>
                    ) : (
                      title
                    )}
                    <p className="mt-0.5 text-[13px] leading-relaxed text-ink-muted">
                      {t(`Pages.Report.Info.${key}.Text`)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="rounded-xl border border-line bg-raised p-5 md:p-7">
          <FeedbackForm variant="page" route={route} initialType={type} />
        </div>
      </div>
    </MainPageLayout>
  );
};
