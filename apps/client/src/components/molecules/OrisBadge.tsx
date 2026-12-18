import orisLogo from '@/assets/icons/oris_icon.svg';
import orisLogoNegative from '@/assets/icons/oris_icon_negative.svg';
import { buildExternalEventUrl } from '@/lib/paths/externalLinks';
import { cn } from '@/lib/utils';
import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/**
 * ORIS wordmark: the orange logo in light theme, the white negative variant in
 * dark theme. Rendered as images so the two SVGs' internal styles never clash.
 */
export function OrisLogo({ className }: { className?: string }) {
  return (
    <>
      <img
        src={orisLogo}
        alt=""
        aria-hidden="true"
        data-variant="light"
        className={cn('h-3 w-auto dark:hidden', className)}
      />
      <img
        src={orisLogoNegative}
        alt=""
        aria-hidden="true"
        data-variant="dark"
        className={cn('hidden h-3 w-auto dark:block', className)}
      />
    </>
  );
}

export interface OrisBadgeProps {
  /** ORIS event id; the badge is not rendered without it. */
  externalEventId: string | null | undefined;
  className?: string;
}

/** Compact link badge to the event in ORIS, opened in a new tab. */
export function OrisBadge({ externalEventId, className }: OrisBadgeProps) {
  const { t } = useTranslation();
  const href = buildExternalEventUrl('ORIS', externalEventId);
  if (!href) return null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('Pages.Event.Detail.OpenInExternalSystem', {
        provider: 'ORIS',
      })}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-raised px-2 text-ink-muted transition-colors hover:bg-sunk hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className
      )}
    >
      <OrisLogo />
      <ArrowUpRight aria-hidden="true" className="size-3" />
    </a>
  );
}
