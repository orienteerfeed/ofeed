import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import * as React from 'react';

/** Border, radius, focus and error treatment shared by every picker field. */
export const pickerFieldClass =
  'flex h-11 w-full items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 text-left text-[15px] text-ink transition-colors focus-visible:border-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive disabled:cursor-not-allowed disabled:opacity-50';

/** Same look for a wrapper that hosts a real text input (typed time field). */
export const pickerWrapperClass =
  'flex h-11 w-full items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 text-[15px] text-ink transition-colors focus-within:border-primary focus-within:ring-1 focus-within:ring-primary has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-1 has-[[aria-invalid=true]]:ring-destructive has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50';

/** Popover card: raised surface, hairline border, 12 px radius, 16 px padding. */
export const pickerPopoverClass =
  'max-h-(--radix-popover-content-available-height) w-auto max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-line bg-raised p-4 text-ink shadow-lg';

export interface PickerTriggerProps extends Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'children'
> {
  icon: LucideIcon;
  /** Formatted value; when empty the placeholder is shown. */
  display?: string | undefined;
  placeholder: string;
}

export const PickerTrigger = React.forwardRef<
  HTMLButtonElement,
  PickerTriggerProps
>(
  (
    { icon: Icon, display, placeholder, className, type = 'button', ...props },
    ref
  ) => (
    <button
      ref={ref}
      type={type}
      className={cn(pickerFieldClass, className)}
      {...props}
    >
      <Icon
        aria-hidden="true"
        className="size-[18px] shrink-0 text-ink-muted"
      />
      <span
        className={cn('min-w-0 flex-1 truncate', !display && 'text-ink-muted')}
      >
        {display || placeholder}
      </span>
    </button>
  )
);
PickerTrigger.displayName = 'PickerTrigger';
