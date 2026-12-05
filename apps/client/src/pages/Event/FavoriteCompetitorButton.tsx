import { Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { useEventFavorites } from './EventFavoritesProvider';

export function FavoriteCompetitorButton({
  competitorId,
  className,
  showLabel = false,
}: {
  competitorId: number | string;
  className?: string;
  showLabel?: boolean;
}) {
  const favorites = useEventFavorites();
  const { t } = useTranslation();
  const id = Number(competitorId);
  if (!favorites || !Number.isSafeInteger(id) || id <= 0) return null;
  const selected = favorites.ids.has(id);
  const label = selected ? t('Favorites.Remove') : t('Favorites.Add');
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={label}
      title={showLabel ? undefined : label}
      disabled={favorites.loading || favorites.pending}
      className={cn(
        'inline-flex shrink-0 items-center rounded-md text-ink-muted hover:bg-sunk hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
        showLabel
          ? 'min-h-11 w-full gap-2 px-2 text-left text-sm'
          : 'h-9 w-9 justify-center',
        selected && 'text-ink',
        className
      )}
      onClick={event => {
        event.stopPropagation();
        void favorites.toggle(id);
      }}
    >
      <Star
        aria-hidden="true"
        className={cn('h-4 w-4 shrink-0', selected && 'fill-current')}
      />
      {showLabel && label}
    </button>
  );
}
