import { buildContours, COVER_HEIGHT, COVER_WIDTH } from '@/lib/eventCover';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';

export interface EventCoverProps {
  /** Seed for the generated cover; the same id always yields the same lines. */
  eventId: string;
  /** Featured image URL; the generated cover is used when missing or broken. */
  imageUrl?: string | null;
  /** Alt text for the featured image. The generated cover is decorative. */
  alt?: string;
  className?: string;
  imageClassName?: string;
}

/** Generated contour-line cover (AC-03); theme tokens drive its colours. */
export function GeneratedCover({
  eventId,
  className,
}: {
  eventId: string;
  className?: string;
}) {
  const paths = useMemo(() => buildContours(eventId), [eventId]);
  return (
    <svg
      data-testid="event-cover-generated"
      aria-hidden
      focusable="false"
      viewBox={`0 0 ${COVER_WIDTH} ${COVER_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      className={cn('block size-full bg-surface text-ink-muted', className)}
    >
      {paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill="none"
          stroke="currentColor"
          strokeOpacity={p.index ? 0.38 : 0.2}
          strokeWidth={p.index ? 2.4 : 1.4}
        />
      ))}
    </svg>
  );
}

/** Featured image with a deterministic generated fallback. */
export function EventCover({
  eventId,
  imageUrl,
  alt = '',
  className,
  imageClassName,
}: EventCoverProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl) && failedUrl !== imageUrl;

  return (
    <div className={cn('relative overflow-hidden bg-surface', className)}>
      {showImage && imageUrl ? (
        <img
          src={imageUrl}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(imageUrl)}
          className={cn('size-full object-cover', imageClassName)}
        />
      ) : (
        <GeneratedCover eventId={eventId} />
      )}
    </div>
  );
}
