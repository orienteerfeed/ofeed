import { useId, useMemo, useState } from 'react';
import { Alert } from '@/components/organisms';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { useIsAuthenticated } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatSecondsToTime } from '@/lib/date';
import { cn } from '@/lib/utils';
import { buildSplitDuel } from './split-duel.utils';

const MY_SPLIT_DUEL_COMPETITOR = gql`
  query MySplitDuelCompetitor($classId: Int!) {
    mySplitDuelCompetitorId(classId: $classId)
  }
`;

type Competitor = Parameters<typeof buildSplitDuel>[0][number] & {
  id: string;
  firstname: string;
  lastname: string;
  organisation: string;
};

const nameOf = ({ firstname, lastname }: Competitor) =>
  `${lastname} ${firstname}`.trim();

/** Only competitors with at least one recorded split can be compared. */
const hasSplits = (competitor: Competitor) =>
  competitor.splits.some(split => split.time != null);

export function SplitDuel({
  competitors: allCompetitors,
  courseCodes,
  classId,
  active,
}: {
  competitors: readonly Competitor[];
  courseCodes?: readonly string[] | undefined;
  classId: number | null;
  active: boolean;
}) {
  const { t, i18n } = useTranslation();
  const isAuthenticated = useIsAuthenticated();
  const competitors = allCompetitors.filter(hasSplits);
  const { data } = useQuery<{ mySplitDuelCompetitorId: number | null }>(
    MY_SPLIT_DUEL_COMPETITOR,
    {
      variables: { classId: classId ?? 0 },
      skip: !isAuthenticated || classId === null || !active,
      fetchPolicy: 'no-cache',
    }
  );
  const ownId =
    isAuthenticated && data?.mySplitDuelCompetitorId != null
      ? String(data.mySplitDuelCompetitorId)
      : null;
  const [manualIds, setSelectedIds] = useState<string[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(true);
  const pickerId = useId();
  const [search, setSearch] = useState('');
  const byId = new Map(
    competitors.map(competitor => [competitor.id, competitor])
  );
  const selectedIds = manualIds ?? (ownId && byId.has(ownId) ? [ownId] : []);
  const selected = selectedIds.flatMap(id => byId.get(id) ?? []);
  const chosen = new Set(selectedIds);
  const query = search.trim().toLocaleLowerCase();
  const visible = competitors
    .filter(competitor =>
      `${nameOf(competitor)} ${competitor.firstname} ${competitor.lastname} ${competitor.organisation}`
        .toLocaleLowerCase()
        .includes(query)
    )
    .sort((a, b) => Number(b.id === ownId) - Number(a.id === ownId));
  const legs =
    selected.length >= 2 ? buildSplitDuel(selected, courseCodes) : [];
  const percent = useMemo(
    () =>
      new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent',
        maximumFractionDigits: 1,
        signDisplay: 'always',
      }),
    [i18n.resolvedLanguage]
  );

  if (competitors.length === 0) {
    return (
      <Alert
        severity="info"
        variant="outlined"
        title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
      >
        {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
          view: t('Pages.Event.Alert.ViewSplits'),
        })}
      </Alert>
    );
  }

  if (competitors.length < 2) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('Pages.Event.Splits.Duel.NeedsCompetitors')}
      </p>
    );
  }

  return (
    <section
      className="mb-4 min-w-0 space-y-3"
      aria-label={t('Pages.Event.Splits.Duel.Title')}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          variant="outline"
          size="sm"
          aria-expanded={pickerOpen}
          aria-controls={pickerId}
          onClick={() => setPickerOpen(open => !open)}
        >
          {t('Pages.Event.Splits.Duel.SelectCompetitors')}
          {selected.length > 0 && (
            <span className="rounded bg-muted px-1.5 tabular-nums">
              {selected.length}
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            className={cn('size-4', pickerOpen && 'rotate-180')}
          />
        </Button>
        {selected.length === 1 && (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Event.Splits.Duel.SelectAnother')}
          </p>
        )}
        {selected.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setSelectedIds([]);
              setSearch('');
              setPickerOpen(true);
            }}
          >
            {t('Pages.Event.Splits.Duel.ClearSelection')}
          </Button>
        )}
      </div>
      <div
        id={pickerId}
        hidden={!pickerOpen}
        className="max-w-lg space-y-2 rounded-lg border bg-card p-3"
      >
        <Input
          type="search"
          value={search}
          onChange={event => setSearch(event.target.value)}
          aria-label={t('Pages.Event.Splits.Duel.Search')}
          placeholder={t('Pages.Event.Splits.Duel.Search')}
        />
        <div className="grid max-h-40 overflow-y-auto sm:grid-cols-2">
          {visible.map(competitor => (
            <label
              key={competitor.id}
              className="flex min-h-10 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-accent"
            >
              <Checkbox
                checked={chosen.has(competitor.id)}
                onCheckedChange={checked =>
                  setSelectedIds(ids => {
                    const current = ids ?? selectedIds;
                    return checked === true
                      ? [...current, competitor.id]
                      : current.filter(id => id !== competitor.id);
                  })
                }
              />
              <span className="min-w-0 break-words">
                {nameOf(competitor)}
                {competitor.organisation && (
                  <span className="block text-xs text-muted-foreground">
                    {competitor.organisation}
                  </span>
                )}
              </span>
            </label>
          ))}
          {!visible.length && (
            <p className="p-2 text-sm text-muted-foreground">
              {t('Pages.Event.Splits.Duel.NoMatches')}
            </p>
          )}
        </div>
      </div>
      {legs.length > 0 && (
        <div className="overflow-hidden rounded-lg border bg-card">
          <p className="border-b px-3 py-2 text-xs text-muted-foreground">
            {t('Pages.Event.Splits.Duel.LegTime')} /{' '}
            {t('Pages.Event.Splits.Duel.CumulativeTime')}
          </p>
          <Table aria-label={t('Pages.Event.Splits.Duel.Title')}>
            <TableHeader className="bg-surface">
              <TableRow>
                <TableHead
                  scope="col"
                  className="sticky left-0 z-10 bg-surface"
                >
                  {t('Pages.Event.Splits.Duel.Leg')}
                </TableHead>
                {selected.map(competitor => (
                  <TableHead
                    key={competitor.id}
                    scope="col"
                    className="min-w-28 whitespace-normal py-2 text-center text-foreground"
                  >
                    {nameOf(competitor)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {legs.map(({ controlCode, cells }, index) => (
                <TableRow key={index}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-card px-2 text-left text-xs font-medium whitespace-nowrap"
                  >
                    {controlCode === null
                      ? t('Pages.Event.Splits.Finish')
                      : `${index + 1} (${controlCode})`}
                  </th>
                  {cells.map(
                    (
                      {
                        time,
                        rank,
                        cumulativeTime,
                        cumulativeRank,
                        loss,
                        largestLoss,
                      },
                      column
                    ) => (
                      <TableCell
                        key={selected[column]!.id}
                        className="text-center tabular-nums"
                      >
                        <div className="flex flex-wrap items-baseline justify-center gap-x-1.5">
                          <span className="sr-only">
                            {t('Pages.Event.Splits.Duel.LegTime')}{' '}
                          </span>
                          <span
                            data-state={
                              largestLoss
                                ? 'largest-loss'
                                : rank === 1
                                  ? 'fastest'
                                  : undefined
                            }
                            className={cn(
                              'font-medium',
                              rank === 1 && 'font-semibold text-success',
                              largestLoss && 'text-error'
                            )}
                          >
                            {time === null ? '—' : formatSecondsToTime(time)}
                          </span>
                          {rank !== undefined && (
                            <span className="text-xs text-muted-foreground">
                              ({rank})
                            </span>
                          )}
                          {rank === 1 && (
                            <span className="sr-only">
                              {t('Pages.Event.Splits.LegendFastestLegTime')}
                            </span>
                          )}
                          {loss !== null && loss > 0 && (
                            <span
                              className={cn(
                                'text-xs whitespace-nowrap',
                                largestLoss
                                  ? 'font-medium text-error'
                                  : 'text-muted-foreground'
                              )}
                            >
                              {percent.format(loss)}
                              {largestLoss && (
                                <span className="sr-only">
                                  {' '}
                                  {t('Pages.Event.Splits.Duel.LargestLoss')}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-center gap-1.5 text-xs text-muted-foreground">
                          <span className="sr-only">
                            {t('Pages.Event.Splits.Duel.CumulativeTime')}{' '}
                          </span>
                          <span
                            data-state={
                              cumulativeRank === 1 ? 'leading' : undefined
                            }
                            className={cn(
                              cumulativeRank === 1 && 'font-medium text-info'
                            )}
                          >
                            {cumulativeTime === null
                              ? '—'
                              : formatSecondsToTime(cumulativeTime)}
                          </span>
                          {cumulativeRank !== undefined && (
                            <span>({cumulativeRank})</span>
                          )}
                          {cumulativeRank === 1 && (
                            <span className="sr-only">
                              {t('Pages.Event.Splits.LegendBestCumulativeTime')}
                            </span>
                          )}
                        </div>
                      </TableCell>
                    )
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="flex flex-wrap gap-x-4 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
            <span className="font-semibold text-success">
              {t('Pages.Event.Splits.LegendFastestLegTime')}
            </span>
            <span className="font-medium text-info">
              {t('Pages.Event.Splits.LegendBestCumulativeTime')}
            </span>
            <span className="font-medium text-error">
              {t('Pages.Event.Splits.Duel.LargestLoss')}
            </span>
          </p>
        </div>
      )}
    </section>
  );
}
