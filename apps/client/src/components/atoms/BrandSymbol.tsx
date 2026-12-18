import {
  BRAND_SYMBOL_ACCENT_PATH,
  BRAND_SYMBOL_BODY_PATH,
  BRAND_SYMBOL_VIEW_BOX,
} from '@/lib/brandSymbol';
import { cn } from '@/lib/utils';
import type { SVGProps } from 'react';

export interface BrandSymbolProps extends Omit<
  SVGProps<SVGSVGElement>,
  'children'
> {
  /** Accessible name. Omit when the symbol sits next to the wordmark. */
  title?: string;
}

/**
 * OFeed symbol: the OF monogram with sharp edges. Two octagonal quarter
 * bands form the O, three bars shortening by a constant step form the F.
 * The outer band uses `--symbol-accent` (darkened Signal in light theme,
 * Signal in dark theme); the rest uses `currentColor`.
 */
export function BrandSymbol({ title, className, ...props }: BrandSymbolProps) {
  return (
    <svg
      viewBox={BRAND_SYMBOL_VIEW_BOX}
      xmlns="http://www.w3.org/2000/svg"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
      className={cn('size-6 shrink-0', className)}
      {...props}
    >
      <path className="fill-symbol-accent" d={BRAND_SYMBOL_ACCENT_PATH} />
      <path fill="currentColor" d={BRAND_SYMBOL_BODY_PATH} />
    </svg>
  );
}
