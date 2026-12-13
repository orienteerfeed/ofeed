import { Button, type ButtonProps } from '@/components/ui/button';
import { feedbackScreenForRouteId } from '@/lib/feedback/technicalData';
import { PATHNAMES } from '@/lib/paths/pathnames';
import { useReportDialogStore } from '@/stores/report-dialog-store';
import type { FeedbackType } from '@repo/shared';
import { Link, useRouterState } from '@tanstack/react-router';
import type { MouseEvent, ReactNode } from 'react';

export interface ReportTriggerProps {
  type?: FeedbackType;
  children: ReactNode;
  /** `plain` renders an unstyled link (footer, menus). */
  variant?: ButtonProps['variant'] | 'plain';
  size?: ButtonProps['size'];
  className?: string;
  /** Called after the dialog opened (e.g. to close a menu). */
  onOpen?: () => void;
}

/**
 * Opens the report dialog/sheet with the current route attached. It is a real
 * link to /report, so it still works without the dialog host, with modifier
 * clicks and with JavaScript-driven navigation.
 */
export function ReportTrigger({
  type = 'bug',
  children,
  variant = 'plain',
  size,
  className,
  onOpen,
}: ReportTriggerProps) {
  const screen = useRouterState({
    select: state => feedbackScreenForRouteId(state.matches.at(-1)?.routeId),
  });
  const hostMounted = useReportDialogStore(state => state.hostMounted);
  const open = useReportDialogStore(state => state.open);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const modified =
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (!hostMounted || modified || event.button !== 0) return;
    event.preventDefault();
    open({ route: screen, type });
    onOpen?.();
  };

  const link = (
    <Link
      {...PATHNAMES.report()}
      search={{ from: screen, type }}
      referrerPolicy="no-referrer"
      onClick={handleClick}
      className={variant === 'plain' ? className : undefined}
    >
      {children}
    </Link>
  );

  if (variant === 'plain') return link;
  return (
    <Button asChild variant={variant} size={size} className={className}>
      {link}
    </Button>
  );
}
