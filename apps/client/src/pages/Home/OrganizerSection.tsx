import { Button } from '@/components/ui/button';
import { PATHNAMES } from '@/lib/paths/pathnames';
import { Link } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import {
  ListOrdered,
  Monitor,
  PenLine,
  Radio,
  type LucideIcon,
} from 'lucide-react';

const FEATURES = [
  {
    key: 'entries',
    icon: PenLine,
    title: 'Pages.Home.Organizers.Entries.Title',
    text: 'Pages.Home.Organizers.Entries.Text',
  },
  {
    key: 'management',
    icon: ListOrdered,
    title: 'Pages.Home.Organizers.Management.Title',
    text: 'Pages.Home.Organizers.Management.Text',
  },
  {
    key: 'sync',
    icon: Radio,
    title: 'Pages.Home.Organizers.Sync.Title',
    text: 'Pages.Home.Organizers.Sync.Text',
  },
  {
    key: 'board',
    icon: Monitor,
    title: 'Pages.Home.Organizers.Board.Title',
    text: 'Pages.Home.Organizers.Board.Text',
  },
] as const satisfies readonly {
  key: string;
  icon: LucideIcon;
  title: string;
  text: string;
}[];

/** "For organisers" band at the end of the landing page. */
export function OrganizerSection({ t }: { t: TFunction }) {
  const myEvents = PATHNAMES.myEvents();
  return (
    <section
      id="organizers"
      aria-labelledby="organizers-heading"
      className="scroll-mt-20 bg-surface"
    >
      <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-8 px-4 py-12 md:px-8 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:px-12">
        <div className="space-y-5">
          <p className="text-xs font-semibold tracking-[0.12em] text-ink-muted uppercase">
            {t('Pages.Home.Organizers.Eyebrow')}
          </p>
          <h2
            id="organizers-heading"
            className="text-[28px] leading-tight font-bold tracking-tight text-balance md:text-4xl"
          >
            {t('Pages.Home.Organizers.Title')}
          </h2>
          <Button asChild className="hidden lg:inline-flex">
            <Link to={myEvents.to}>{t('Pages.Home.Organizers.Cta')}</Link>
          </Button>
        </div>
        <ul className="divide-y divide-line border-b border-line">
          {FEATURES.map(({ key, icon: Icon, title, text }) => (
            <li
              key={key}
              className="grid gap-1 py-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-6 md:py-5"
            >
              <h3 className="flex items-center gap-3 font-semibold md:text-lg">
                <Icon aria-hidden className="size-5 shrink-0" />
                {t(title)}
              </h3>
              <p className="hidden text-sm text-ink-muted md:block">
                {t(text)}
              </p>
            </li>
          ))}
        </ul>
        <Button
          asChild
          variant="outline"
          className="justify-self-start lg:hidden"
        >
          <Link to={myEvents.to}>{t('Pages.Home.Organizers.Cta')}</Link>
        </Button>
      </div>
    </section>
  );
}
