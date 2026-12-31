import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Star } from 'lucide-react';
import type { CrossClassCandidates } from '@repo/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  competitorName,
  filterCandidates,
  MAX_CROSS_CLASS_OTHERS,
  MAX_PICKER_ROWS,
  sharedLegsByClass,
  type PickerFilter,
} from './cross-class-duel.utils';

const FILTERS = ['mine', 'favorites', 'all'] as const;

export function CrossClassDuelPicker({
  candidates,
  referenceId,
  selectedIds,
  favoriteIds,
  ownIds,
  busy,
  onReference,
  onToggle,
}: {
  candidates: CrossClassCandidates;
  referenceId: number | null;
  selectedIds: readonly number[];
  favoriteIds: ReadonlySet<number>;
  ownIds: readonly number[];
  busy: boolean;
  onReference: (id: number) => void;
  onToggle: (id: number) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PickerFilter>('all');
  const classNames = new Map(candidates.classes.map(c => [c.id, c.name]));
  const shared = sharedLegsByClass(candidates.classes);
  const chosen = new Set(selectedIds);
  const full = chosen.size >= MAX_CROSS_CLASS_OTHERS;
  const matches = filterCandidates(candidates, {
    filter,
    search,
    favoriteIds,
    ownIds,
    referenceId,
  });
  const filterLabel = {
    mine: t('Pages.Event.Splits.CrossClass.MyResult'),
    favorites: t('Pages.Event.Splits.CrossClass.Favorites'),
    all: t('Pages.Event.Splits.CrossClass.AllCompetitors'),
  };

  return (
    <div className="space-y-2 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.filter(key => key !== 'mine' || ownIds.length > 0).map(key => (
          <Button
            key={key}
            size="sm"
            variant={filter === key ? 'secondary' : 'ghost'}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {filterLabel[key]}
          </Button>
        ))}
      </div>
      <Input
        type="search"
        value={search}
        onChange={event => setSearch(event.target.value)}
        aria-label={t('Pages.Event.Splits.CrossClass.Search')}
        placeholder={t('Pages.Event.Splits.CrossClass.Search')}
      />
      <p role="status" className="text-xs text-muted-foreground">
        {t('Pages.Event.Splits.CrossClass.SelectedCount', {
          selected: chosen.size + (referenceId === null ? 0 : 1),
          max: MAX_CROSS_CLASS_OTHERS + 1,
        })}
      </p>
      <ul className="max-h-64 divide-y overflow-y-auto">
        {matches.slice(0, MAX_PICKER_ROWS).map(row => {
          const name = competitorName(row);
          const className = classNames.get(row.classId) ?? '';
          const isReference = row.id === referenceId;
          const legs = shared.get(row.classId);
          return (
            <li key={row.id} className="flex items-center gap-2 py-1.5">
              <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={isReference || chosen.has(row.id)}
                  disabled={
                    busy || isReference || (full && !chosen.has(row.id))
                  }
                  onCheckedChange={() => onToggle(row.id)}
                />
                <span className="min-w-0 break-words">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {name}
                    {favoriteIds.has(row.id) && (
                      <>
                        <Star
                          aria-hidden="true"
                          className="size-3.5 fill-current text-warning"
                        />
                        <span className="sr-only">
                          {t('Pages.Event.Splits.CrossClass.Favorite')}
                        </span>
                      </>
                    )}
                    {ownIds.includes(row.id) && (
                      <Badge variant="secondary">
                        {t('Pages.Event.Splits.CrossClass.MyResult')}
                      </Badge>
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {[
                      className,
                      row.organisation,
                      referenceId !== null && !isReference && legs != null
                        ? t('Pages.Event.Splits.CrossClass.SharedLegs', {
                            count: legs,
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
              </label>
              {isReference ? (
                <Badge variant="outline">
                  {t('Pages.Event.Splits.CrossClass.Reference')}
                </Badge>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => onReference(row.id)}
                  aria-label={t(
                    'Pages.Event.Splits.CrossClass.SetReferenceFor',
                    {
                      name,
                    }
                  )}
                >
                  {t('Pages.Event.Splits.CrossClass.SetReference')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {matches.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">
          {filter === 'favorites' && !search
            ? t('Pages.Event.Splits.CrossClass.NoFavorites')
            : t('Pages.Event.Splits.CrossClass.NoMatches')}
        </p>
      )}
      {matches.length > MAX_PICKER_ROWS && (
        <p className="text-xs text-muted-foreground">
          {t('Pages.Event.Splits.CrossClass.RefineSearch', {
            count: matches.length - MAX_PICKER_ROWS,
          })}
        </p>
      )}
    </div>
  );
}
