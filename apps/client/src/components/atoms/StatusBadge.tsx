import { cn } from '@/lib/utils';
import {
  CalendarClock,
  CheckCircle2,
  FilePen,
  Radio,
  RefreshCw,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';

export type StatusTone =
  'LIVE' | 'UPCOMING' | 'DONE' | 'DRAFT' | 'OFFLINE' | 'RECONNECTING';

const tones: Record<StatusTone, { icon: LucideIcon; className: string }> = {
  LIVE: { icon: Radio, className: 'border-live/40 bg-live-soft text-live' },
  UPCOMING: {
    icon: CalendarClock,
    className: 'border-upcoming/40 text-upcoming',
  },
  DONE: { icon: CheckCircle2, className: 'border-line text-done' },
  DRAFT: { icon: FilePen, className: 'border-draft/40 text-draft' },
  OFFLINE: { icon: WifiOff, className: 'border-line text-offline' },
  RECONNECTING: {
    icon: RefreshCw,
    className: 'border-warning/40 text-warning',
  },
};

export interface StatusBadgeProps {
  status: StatusTone;
  /** Translated label; status is never conveyed by colour alone. */
  label: string;
  className?: string;
}

/** Event or sync status: icon + text label, colour from the status tokens. */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const tone = tones[status];
  const Icon = tone.icon;
  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border bg-raised px-2 text-xs font-bold uppercase tracking-[0.04em] whitespace-nowrap',
        tone.className,
        className
      )}
    >
      {status === 'LIVE' ? (
        <span
          aria-hidden
          className="size-1.5 rounded-full bg-live animate-live-pulse"
        />
      ) : (
        <Icon aria-hidden className="size-3.5" />
      )}
      {label}
    </span>
  );
}
