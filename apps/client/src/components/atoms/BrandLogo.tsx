import { cn } from '@/lib/utils';
import { BrandSymbol } from './BrandSymbol';

export interface BrandLogoProps {
  className?: string;
  /** `md` for headers (24 px symbol), `sm` for the mobile top bar and footer. */
  size?: 'sm' | 'md' | 'lg';
  /** Show only the symbol (wordmark stays available to screen readers). */
  symbolOnly?: boolean;
}

const sizes = {
  sm: { symbol: 'size-5', word: 'text-lg' },
  md: { symbol: 'size-6', word: 'text-[22px]' },
  lg: { symbol: 'size-9', word: 'text-[32px]' },
} as const;

/**
 * Logo lockup. "OFEED" in capitals is the wordmark only; running text uses
 * "OFeed" (see docs/specs/ofeed-rebranding.md, Terminology).
 */
export function BrandLogo({
  className,
  size = 'md',
  symbolOnly = false,
}: BrandLogoProps) {
  const s = sizes[size];
  return (
    <span className={cn('inline-flex items-center gap-2 text-ink', className)}>
      <BrandSymbol className={s.symbol} />
      <span
        className={cn(
          'font-bold leading-none tracking-[-0.03em]',
          s.word,
          symbolOnly && 'sr-only'
        )}
      >
        OFEED
      </span>
    </span>
  );
}
