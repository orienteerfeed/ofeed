import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import React, { forwardRef } from 'react';

import { cn } from '@/lib/utils';
import { AlertDescription, AlertTitle } from '../molecules';

const alertVariants = cva(
  'relative w-full rounded-xl p-4 flex items-start gap-2 text-ink [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg+div]:translate-y-[-3px] [&:has(svg)]:pl-12',
  {
    variants: {
      variant: {
        default: 'text-ink',
        filled: 'border border-transparent',
        outlined: 'border bg-raised',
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
    filled: 'bg-success/10 text-ink',
    outlined: 'border-success/50',
    icon: 'text-success',
  },
  info: {
    filled: 'bg-info/10 text-ink',
    outlined: 'border-info/50',
    icon: 'text-info',
  },
  warning: {
    filled: 'bg-warning/10 text-ink',
    outlined: 'border-warning/50',
    icon: 'text-warning',
  },
  error: {
    filled: 'bg-live-soft text-ink',
    outlined: 'border-error/50',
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
    className: severityColors[severity].icon,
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
          resolvedVariant !== 'default' &&
            severityColors[severity]?.[
              resolvedVariant as 'filled' | 'outlined'
            ],
          className
        )}
        {...props}
      >
        <SeverityIcon severity={severity} variant={resolvedVariant} size={24} />
        <div className="flex-1">
          {title && <AlertTitle>{title}</AlertTitle>}
          {children && <AlertDescription>{children}</AlertDescription>}
        </div>
      </div>
    );
  }
);

Alert.displayName = 'Alert';

export { Alert };
