import { GeneratedCover } from '@/components/atoms/EventCover';
import { ReportTrigger } from '@/components/molecules/ReportTrigger';
import { Button } from '@/components/ui/button';
import { Link, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { MainPageLayout } from '../../templates/MainPageLayout';

/** Orienteering control flag: white square, orange lower-right half. */
function ControlFlag() {
  return (
    <svg
      data-testid="control-flag"
      aria-hidden
      focusable="false"
      viewBox="0 0 56 56"
      className="size-12 drop-shadow-sm md:size-14"
    >
      <rect
        x="0.5"
        y="0.5"
        width="55"
        height="55"
        fill="#ffffff"
        stroke="#00000022"
      />
      {/* IOF control flag orange (#F26B1D); no theme token exists for it. */}
      <path d="M56 0 L56 56 L0 56 Z" fill="#F26B1D" />
    </svg>
  );
}

export interface ErrorStateViewProps {
  code: '404' | '403';
  /** `flag` = control flag (404, event area); `stripes` = out-of-bounds. */
  art: 'flag' | 'stripes';
  title: string;
  description: string;
  /** Seed for the contour art so each variant keeps its own terrain. */
  seed: string;
}

/** Shared 404/403 view: contour disc art, title, text, back and home actions. */
export function ErrorStateView({
  code,
  art,
  title,
  description,
  seed,
}: ErrorStateViewProps) {
  const { t } = useTranslation(['translation', 'common']);
  const router = useRouter();

  return (
    <MainPageLayout t={t}>
      <section
        aria-labelledby="error-title"
        data-error-code={code}
        data-error-art={art}
        className="mx-auto flex min-h-[calc(100vh-14rem)] max-w-[560px] flex-col items-center justify-center px-6 py-12 text-center"
      >
        <div className="relative mb-5 size-[180px] overflow-hidden rounded-full md:size-[220px]">
          <GeneratedCover eventId={seed} />
          {art === 'stripes' && (
            <div
              data-testid="out-of-bounds-stripes"
              aria-hidden
              className="absolute inset-0 bg-[repeating-linear-gradient(90deg,var(--course)_0_8px,transparent_8px_16px)] opacity-90"
            />
          )}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
            {art === 'flag' && <ControlFlag />}
            <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold tabular-nums text-primary-foreground">
              {code}
            </span>
          </div>
        </div>
        <h1
          id="error-title"
          className="text-[28px] font-bold leading-tight tracking-[-0.025em] text-ink md:text-[38px]"
        >
          {title}
        </h1>
        <p className="mt-3 max-w-[520px] text-[15px] leading-relaxed text-ink-muted">
          {description}
        </p>
        <div className="mt-6 grid w-full grid-cols-2 gap-3 md:flex md:w-auto md:justify-center">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => router.history.back()}
          >
            {t('Back', { ns: 'common' })}
          </Button>
          <Button asChild size="lg">
            <Link to="/">{t('Pages.ErrorPages.Home')}</Link>
          </Button>
        </div>
        <p className="mt-5 text-sm text-ink-muted">
          <ReportTrigger className="font-semibold text-ink underline underline-offset-4">
            {t('Pages.ErrorPages.ReportProblem')}
          </ReportTrigger>
        </p>
      </section>
    </MainPageLayout>
  );
}
