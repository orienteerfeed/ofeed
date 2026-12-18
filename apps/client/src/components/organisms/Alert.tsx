import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import React, { forwardRef } from 'react';

import { cn } from '@/lib/utils';
import { AlertDescription, AlertTitle } from '../molecules';

// Split alert: a severity bar on the left, an 18 px severity icon aligned
// with the first text line, semibold title and muted description.
const alertVariants = cva(
  'relative flex w-full items-start gap-3 rounded-md border-l-[3px] px-4 py-3 text-sm text-ink',
  {
    variants: {
      variant: {
        default: 'bg-surface',
        filled: '',
        outlined: 'border border-line border-l-[3px] bg-raised',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

// Severity colours come from the semantic status tokens in index.css.
// Status is never colour-only: every alert renders a severity icon too.
const severityColors = {
  success: {
    bar: 'border-l-success',
    filled: 'bg-success/10',
    icon: 'text-success',
  },
  info: {
    bar: 'border-l-info',
    filled: 'bg-info/10',
    icon: 'text-info',
  },
  warning: {
    bar: 'border-l-warning',
    filled: 'bg-warning/10',
    icon: 'text-warning',
  },
  error: {
    bar: 'border-l-error',
    filled: 'bg-live-soft dark:bg-error/10',
    icon: 'text-error',
  },
} as const;

// Define types for severity and variant
type SeverityType = 'success' | 'info' | 'warning' | 'error';
type AlertVariant = 'default' | 'filled' | 'outlined';

interface SeverityIconProps {
  severity: SeverityType;
  variant?: AlertVariant;
  size?: number | string;
}

const SeverityIcon = ({
  severity,
  variant = 'default',
  size = 24,
}: SeverityIconProps) => {
  const iconProps = {
    size,
    'aria-hidden': true,
    'data-variant': variant,
    className: cn('mt-px shrink-0', severityColors[severity].icon),
  };

  switch (severity) {
    case 'success':
      return <CheckCircle2 {...iconProps} />;
    case 'warning':
      return <AlertTriangle {...iconProps} />;
    case 'error':
      return <AlertCircle {...iconProps} />;
    case 'info':
      return <Info {...iconProps} />;
    default:
      return null;
  }
};

export interface AlertProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  title?: string;
  severity?: SeverityType;
}

const Alert = forwardRef<HTMLDivElement, AlertProps>(
  (
    {
      title,
      severity = 'info',
      children,
      className,
      variant, // Remove default value here since it comes from VariantProps
      ...props
    },
    ref
  ) => {
    // Resolve the variant, handling the potential null case
    const resolvedVariant: AlertVariant = variant || 'default';

    return (
      <div
        ref={ref}
        role="alert"
        className={cn(
          alertVariants({ variant: resolvedVariant }),
          severityColors[severity].bar,
          resolvedVariant === 'filled' && severityColors[severity].filled,
          className
        )}
        {...props}
      >
        <SeverityIcon severity={severity} variant={resolvedVariant} size={18} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {title && <AlertTitle>{title}</AlertTitle>}
          {children && <AlertDescription>{children}</AlertDescription>}
        </div>
      </div>
    );
  }
);

Alert.displayName = 'Alert';

export { Alert };
