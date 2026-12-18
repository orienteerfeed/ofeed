import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';

interface QuietForestTextProps {
  t: TFunction;
  children?: ReactNode;
}

/** Headline and hint of the LIVE panel when nothing is running. */
export function QuietForestText({ t, children }: QuietForestTextProps) {
  return (
    <div className="relative max-w-[30rem] space-y-1.5 lg:max-w-[min(30rem,55%)] xl:max-w-[min(30rem,60%)]">
      <p className="text-2xl leading-tight font-bold tracking-tight text-balance text-ink md:text-[28px]">
        {t('Pages.Home.Hero.NoLiveNowTitle')}
      </p>
      <p className="text-sm leading-relaxed text-ink-muted md:text-[15px]">
        {t('Pages.Home.Hero.NoLiveNowHint')}
      </p>
      {children}
    </div>
  );
}
