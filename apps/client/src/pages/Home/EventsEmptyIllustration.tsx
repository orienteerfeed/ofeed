import { cn } from '@/lib/utils';
import type { CSSProperties } from 'react';

// Hand-drawn event arena (start, finish, radio controls, entries, IT centre,
// results). The SVG is pure black line art, so it is used as a CSS mask and
// painted with the current text colour: it follows light and dark themes
// without filters. The image is only requested when the empty state renders.
const ILLUSTRATION_URL = '/images/illustrations/2025_orienteerfeed_v03_all.svg';

const maskStyle: CSSProperties = {
  maskImage: `url(${ILLUSTRATION_URL})`,
  maskRepeat: 'no-repeat',
  maskPosition: 'center',
  maskSize: 'contain',
  WebkitMaskImage: `url(${ILLUSTRATION_URL})`,
  WebkitMaskRepeat: 'no-repeat',
  WebkitMaskPosition: 'center',
  WebkitMaskSize: 'contain',
};

interface EventsEmptyIllustrationProps {
  className?: string;
}

export function EventsEmptyIllustration({
  className,
}: EventsEmptyIllustrationProps) {
  return (
    <div
      aria-hidden="true"
      data-testid="events-empty-illustration"
      className={cn(
        'mx-auto aspect-[25/17] w-full bg-ink-muted opacity-60',
        className
      )}
      style={maskStyle}
    />
  );
}
