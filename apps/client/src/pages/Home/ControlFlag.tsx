import { cn } from '@/lib/utils';

interface ControlFlagProps {
  className?: string;
}

/**
 * Orienteering control flag: a square split diagonally into a white and an
 * orange half, hanging on a short string. Decorative; it sways gently unless
 * the user prefers reduced motion.
 */
export function ControlFlag({ className }: ControlFlagProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-testid="control-flag"
      viewBox="0 0 32 40"
      className={cn(
        'h-12 w-10 origin-top text-ink-muted motion-safe:animate-flag-sway',
        className
      )}
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeWidth={1.5}
    >
      <path d="M16 1v7" strokeLinecap="round" />
      <path d="M4 8h24v24H4z" className="fill-raised" />
      <path d="M28 8v24H4z" className="fill-closing" stroke="none" />
      <path d="M4 8h24v24H4zM28 8 4 32" />
    </svg>
  );
}
