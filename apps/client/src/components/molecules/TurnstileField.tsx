import type { TurnstileStatus } from '@/hooks/useTurnstile';
import { CircleCheck, Loader, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface TurnstileFieldProps {
  status: TurnstileStatus;
  containerRef: (node: HTMLDivElement | null) => void;
  /** mailto: link prefilled from the form, when a mailbox is configured. */
  mailtoHref: string | null;
  issuesHref: string;
}

/**
 * Spam check. When Turnstile is not configured or cannot load (blocked by an
 * extension, network, CSP) the form explains it and offers a fallback.
 */
export function TurnstileField({
  status,
  containerRef,
  mailtoHref,
  issuesHref,
}: TurnstileFieldProps) {
  const { t } = useTranslation();

  if (status === 'unconfigured' || status === 'failed') {
    return (
      <div
        role="alert"
        data-testid="turnstile-fallback"
        className="rounded-lg border border-line bg-surface p-4 text-sm"
      >
        <p className="flex items-center gap-2 font-semibold text-ink">
          <ShieldAlert aria-hidden className="size-4" />
          {t('Pages.Report.Spam.Unavailable.Title')}
        </p>
        <p className="mt-1 text-ink-muted">
          {t(
            status === 'unconfigured'
              ? 'Pages.Report.Spam.Unavailable.Unconfigured'
              : 'Pages.Report.Spam.Unavailable.Failed'
          )}
        </p>
        <p className="mt-3">
          {mailtoHref ? (
            <a
              href={mailtoHref}
              className="font-semibold text-ink underline underline-offset-4"
            >
              {t('Pages.Report.Spam.Unavailable.Mailto')}
            </a>
          ) : (
            <a
              href={issuesHref}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-ink underline underline-offset-4"
            >
              {t('Pages.Report.Spam.Unavailable.GitHub')}
            </a>
          )}
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="turnstile-field"
      className="rounded-lg border border-line bg-surface p-3"
    >
      <div ref={containerRef} className="min-h-[65px]" />
      <p
        role="status"
        className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted"
      >
        {status === 'verified' ? (
          <CircleCheck aria-hidden className="size-3.5 text-success" />
        ) : (
          <Loader aria-hidden className="size-3.5" />
        )}
        {t(
          status === 'verified'
            ? 'Pages.Report.Spam.Verified'
            : status === 'loading'
              ? 'Pages.Report.Spam.Loading'
              : 'Pages.Report.Spam.Waiting'
        )}
      </p>
    </div>
  );
}
