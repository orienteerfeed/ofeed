import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

// Split alert: calm surface, a severity bar on the left and an 18 px icon in
// the first grid column (when the alert renders one).
const alertVariants = cva(
  'relative grid w-full gap-x-3 gap-y-0.5 rounded-md border border-line border-l-[3px] bg-surface px-4 py-3 text-sm text-ink has-[>svg]:grid-cols-[18px_minmax(0,1fr)] [&>svg]:size-[18px] [&>svg]:translate-y-px [&>svg~*]:col-start-2',
  {
    variants: {
      variant: {
        default: 'border-l-line-strong [&>svg]:text-ink-muted',
        destructive:
          'border-l-error bg-live-soft/60 dark:bg-error/10 [&>svg]:text-error',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, ...props }, ref) => (
  <div
    ref={ref}
    role="alert"
    className={cn(alertVariants({ variant }), className)}
    {...props}
  />
));
Alert.displayName = 'Alert';

const AlertTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn('font-semibold leading-snug text-ink', className)}
    {...props}
  />
));
AlertTitle.displayName = 'AlertTitle';

const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn('text-sm text-ink-muted [&_p]:leading-relaxed', className)}
    {...props}
  />
));
AlertDescription.displayName = 'AlertDescription';

export { Alert, AlertTitle, AlertDescription };
