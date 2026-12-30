import { Button } from '@/components/ui/button';
import {
  buildLocalizedDocsUrl,
  externalLinks,
} from '@/lib/paths/externalLinks';
import {
  ArrowRight,
  BookOpen,
  ChartNoAxesColumn,
  ChevronRight,
  Github,
  Heart,
  Languages,
  LifeBuoy,
  Link2,
  Monitor,
  Pencil,
  Radio,
  Scale,
  ShieldCheck,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { MainPageLayout } from '../../templates/MainPageLayout';

const FACTS = [
  { key: 'License', icon: Scale },
  { key: 'Languages', icon: Languages },
  { key: 'Integrations', icon: Link2 },
  { key: 'Board', icon: Monitor },
] as const satisfies ReadonlyArray<{ key: string; icon: LucideIcon }>;

const CAPABILITIES = [
  { key: 'LiveSync', icon: Radio },
  { key: 'LateChanges', icon: UserPlus },
  { key: 'ReliableResults', icon: ShieldCheck },
  { key: 'OnSiteEntries', icon: Pencil },
  { key: 'SplitAnalysis', icon: ChartNoAxesColumn },
  { key: 'ResultBoards', icon: Monitor },
] as const satisfies ReadonlyArray<{ key: string; icon: LucideIcon }>;

/** Project authors; roles, clubs and bios adapted from PRs #187 and #202 (AC-04d). */
const AUTHORS = [
  { key: 'MartinKrivda', name: 'Martin Křivda', github: 'martinkrivda' },
  { key: 'LukasKettner', name: 'Lukáš Kettner', github: 'lukaskett' },
] as const;

const OTHER_CONTRIBUTORS = ['David Duran', 'Jiri Rydel', 'Jan Sháněl'];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map(part => part[0] ?? '')
    .join('')
    .toUpperCase();

const eyebrowClass =
  'text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted';
const linkFocus =
  'rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const AboutPage = () => {
  const { t, i18n } = useTranslation();
  const docsUrl = buildLocalizedDocsUrl(i18n.resolvedLanguage ?? i18n.language);
  const contributorsUrl = `${externalLinks.github}/graphs/contributors`;
  const helpLinks = [
    { key: 'Docs' as const, icon: BookOpen, href: docsUrl, mobileOnly: false },
    {
      key: 'Troubleshooting' as const,
      icon: LifeBuoy,
      href: `${externalLinks.github}/issues`,
      mobileOnly: false,
    },
    {
      key: 'Support' as const,
      icon: Heart,
      href: externalLinks.buyMeCoffee,
      mobileOnly: true,
    },
  ];

  return (
    <MainPageLayout t={t} pageName={t('Templates.Routes.About')}>
      <div className="mx-auto max-w-[1440px] px-4 md:px-8 lg:px-12">
        {/* Intro + key facts */}
        <section
          aria-labelledby="about-title"
          className="grid gap-8 py-8 md:py-16 lg:grid-cols-[minmax(0,1fr)_528px] lg:gap-24 lg:py-20"
        >
          <div className="space-y-4">
            <p className={eyebrowClass}>{t('Pages.About.Eyebrow')}</p>
            <h1
              id="about-title"
              className="max-w-[720px] text-[30px] font-bold leading-[1.08] tracking-[-0.025em] text-ink md:text-[44px]"
            >
              {t('Pages.About.Title')}
            </h1>
            <p className="max-w-[720px] text-[15px] leading-relaxed text-ink-muted md:text-[17px]">
              {t('Pages.About.Lead')}
            </p>
          </div>
          <dl className="self-center border-t border-line">
            {FACTS.map(({ key, icon: Icon }) => (
              <div
                key={key}
                className="flex items-center gap-3 border-b border-line py-2.5 md:py-3"
              >
                <Icon aria-hidden className="size-4 shrink-0 text-ink-muted" />
                <dt className="sr-only text-[13px] text-ink-muted md:not-sr-only md:w-[100px] md:shrink-0">
                  {t(`Pages.About.Facts.${key}.Label`)}
                </dt>
                <dd className="text-sm font-semibold text-ink md:text-[15px] md:font-medium">
                  {t(`Pages.About.Facts.${key}.Value`)}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Capabilities */}
        <section
          aria-labelledby="about-capabilities"
          className="pb-12 md:pb-16"
        >
          <h2
            id="about-capabilities"
            className="mb-6 text-[22px] font-bold tracking-[-0.02em] text-ink md:mb-10 md:text-[28px]"
          >
            {t('Pages.About.Capabilities.Title')}
          </h2>
          <ul className="grid gap-x-8 md:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map(({ key, icon: Icon }) => (
              <li key={key} className="border-t border-line py-5 md:py-6">
                <Icon aria-hidden className="mb-2 size-[18px] text-ink" />
                <h3 className="text-[16px] font-semibold text-ink md:text-[17px]">
                  {t(`Pages.About.Capabilities.${key}.Title`)}
                </h3>
                <p className="mt-1 text-sm text-ink-muted">
                  {t(`Pages.About.Capabilities.${key}.Description`)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Authors */}
      <section aria-labelledby="about-authors" className="bg-surface">
        <div className="mx-auto max-w-[1440px] px-4 py-8 md:px-8 md:py-16 lg:px-12">
          <p className={eyebrowClass}>{t('Pages.About.Authors.Eyebrow')}</p>
          <h2
            id="about-authors"
            className="mt-2 text-[22px] font-bold tracking-[-0.02em] text-ink md:text-[28px]"
          >
            {t('Pages.About.Authors.Title')}
          </h2>
          <p className="mt-3 max-w-[720px] text-sm leading-relaxed text-ink-muted md:text-[15px]">
            {t('Pages.About.Authors.Lead')}
          </p>
          <ul className="mt-5 grid gap-3 md:mt-8 md:grid-cols-2 md:gap-6">
            {AUTHORS.map(author => (
              <li
                key={author.key}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-xl border border-line bg-raised p-4 md:items-start md:gap-x-5 md:gap-y-2 md:p-6"
              >
                <span
                  aria-hidden
                  className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-bold text-primary-foreground md:row-span-3 md:size-[72px] md:text-2xl"
                >
                  {initials(author.name)}
                </span>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-ink md:text-xl">
                    {author.name}
                  </h3>
                  <p className="text-[13px] font-medium text-ink-muted">
                    {t(`Pages.About.Authors.${author.key}.Role`)}
                  </p>
                </div>
                <p className="col-span-2 text-sm leading-relaxed text-ink-muted md:col-span-1 md:col-start-2">
                  {t(`Pages.About.Authors.${author.key}.Bio`)}
                </p>
                <a
                  href={`https://github.com/${author.github}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`col-span-2 inline-flex w-fit items-center gap-1.5 text-[13px] font-semibold text-ink hover:underline md:col-span-1 md:col-start-2 ${linkFocus}`}
                >
                  <Github aria-hidden className="size-3.5" />
                  github.com/{author.github}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col gap-3 border-line md:mt-8 md:flex-row md:items-center md:justify-between md:border-t md:pt-6">
            <p className="text-sm text-ink-muted">
              {t('Pages.About.Authors.Others', {
                names: OTHER_CONTRIBUTORS.join(', '),
              })}
            </p>
            <a
              href={contributorsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 text-sm font-semibold text-ink hover:underline ${linkFocus}`}
            >
              {t('Pages.About.Authors.AllContributors')}
              <ArrowRight aria-hidden className="size-4" />
            </a>
          </div>
        </div>
      </section>

      {/* Open source + help */}
      <div className="mx-auto grid max-w-[1440px] gap-8 px-4 py-8 md:px-8 md:py-16 lg:grid-cols-2 lg:gap-14 lg:px-12">
        <section aria-labelledby="about-open-source" className="space-y-4">
          <h2
            id="about-open-source"
            className="text-[22px] font-bold tracking-[-0.02em] text-ink md:text-[28px]"
          >
            {t('Pages.About.OpenSource.Title')}
          </h2>
          <p className="max-w-[620px] text-sm leading-relaxed text-ink-muted md:text-[15px]">
            {t('Pages.About.OpenSource.Description')}
          </p>
          <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:gap-3">
            <Button asChild size="lg">
              <a
                href={externalLinks.github}
                target="_blank"
                rel="noopener noreferrer"
              >
                GitHub
              </a>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a
                href={externalLinks.discord}
                target="_blank"
                rel="noopener noreferrer"
              >
                Discord
              </a>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="hidden md:inline-flex"
            >
              <a
                href={externalLinks.buyMeCoffee}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('Pages.About.Help.Support.Title')}
              </a>
            </Button>
          </div>
        </section>

        <section aria-labelledby="about-help">
          <h2
            id="about-help"
            className="sr-only text-[28px] font-bold tracking-[-0.02em] text-ink md:not-sr-only md:mb-4 md:block"
          >
            {t('Pages.About.Help.Title')}
          </h2>
          <ul className="border-t border-line">
            {helpLinks.map(({ key, icon: Icon, href, mobileOnly }) => (
              <li
                key={key}
                className={`border-b border-line ${mobileOnly ? 'md:hidden' : ''}`}
              >
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex items-center gap-3 py-4 hover:bg-surface md:py-5 ${linkFocus}`}
                >
                  <Icon aria-hidden className="size-[18px] shrink-0 text-ink" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-ink">
                      {t(`Pages.About.Help.${key}.Title`)}
                    </span>
                    <span className="hidden text-[13px] text-ink-muted md:block">
                      {t(`Pages.About.Help.${key}.Description`)}
                    </span>
                  </span>
                  <ArrowRight
                    aria-hidden
                    className="hidden size-4 text-ink md:block"
                  />
                  <ChevronRight
                    aria-hidden
                    className="size-4 text-ink-muted md:hidden"
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </MainPageLayout>
  );
};

export default AboutPage;
