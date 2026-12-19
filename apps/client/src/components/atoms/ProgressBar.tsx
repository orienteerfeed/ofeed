import { cn } from '@/lib/utils';

export interface ProgressBarProps {
  /** 0..1 */
  value: number;
  label: string;
  className?: string;
}

/** Thin determinate progress bar (roadmap milestones). */
export function ProgressBar({ value, label, className }: ProgressBarProps) {
  const percent = Math.round(Math.min(Math.max(value, 0), 1) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn(
        'h-1.5 w-full overflow-hidden rounded-full bg-surface',
        className
      )}
    >
      <div
        className="h-full rounded-full bg-primary"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
