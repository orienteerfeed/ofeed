import { CreditCard, Search } from 'lucide-react';
import { memo, useDeferredValue, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatMinor } from '@/lib/office/money';
import { matchesQuery } from '@/lib/office/transaction';
import { cn } from '@/lib/utils';

import { clock } from '../StartList/start-list.utils';
import {
  contactName,
  dueMinor,
  fullName,
  orderPeople,
  type DeskOrder,
  type OfficeView,
} from './office-view';
import type {
  OfficeEntry,
  OfficeListedCompetitor,
  OfficeOrder,
} from './useOfficeData';

const ROW =
  'block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const orderText = (order: DeskOrder) => [
  order.paymentReference,
  order.contactLastname,
  order.contactFirstname,
  ...orderPeople(order).flatMap(person => [person.name, person.className]),
  ...('items' in order
    ? order.items.flatMap(item => [
        item.registration,
        item.organisation,
        item.card,
      ])
    : []),
];

export interface OfficeSidePanelProps {
  query: string;
  onQuery: (query: string) => void;
  /** null while loading or without the permission. */
  waiting: OfficeOrder[] | null;
  competitors: OfficeListedCompetitor[] | null;
  /** Orders found by the server; null without a search. */
  found: OfficeEntry[] | null;
  canReadOrders: boolean;
  failed: boolean;
  recorded: Readonly<Record<string, number>>;
  view: OfficeView;
  timezone: string;
  locale: string;
  onOrder: (order: DeskOrder) => void;
  onCompetitor: (competitorId: number) => void;
}

/** Orders waiting for approval and everybody entered, under one search. */
export function OfficeSidePanel({
  query,
  onQuery,
  waiting,
  competitors,
  found,
  canReadOrders,
  failed,
  recorded,
  view,
  timezone,
  locale,
  onOrder,
  onCompetitor,
}: OfficeSidePanelProps) {
  const { t } = useTranslation();
  const filter = useDeferredValue(query.trim());
  const shownWaiting = useMemo(
    () =>
      (waiting ?? []).filter(order => matchesQuery(filter, orderText(order))),
    [waiting, filter]
  );
  const shownCompetitors = useMemo(
    () =>
      (competitors ?? []).filter(item =>
        matchesQuery(filter, [
          fullName(item),
          item.registration,
          item.organisation,
          item.className,
          item.card,
          item.bibNumber,
        ])
      ),
    [competitors, filter]
  );
  // The waiting ones are listed above.
  const others = (found ?? []).filter(
    order => !waiting?.some(item => item.id === order.id)
  );
  const orderRow = (order: DeskOrder) => (
    <OrderRow
      key={order.id}
      order={order}
      due={dueMinor(order, recorded)}
      current={view.kind === 'order' && view.order.id === order.id}
      locale={locale}
      onSelect={onOrder}
    />
  );

  return (
    <aside
      aria-label={t('Pages.Office.Panel.Title')}
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-line bg-raised p-3 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)]"
    >
      <div className="grid gap-1.5">
        <Label htmlFor="office-search-input">
          {t('Pages.Office.Panel.Search')}
        </Label>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="absolute top-3 left-2.5 size-4 text-ink-muted"
          />
          <Input
            id="office-search-input"
            type="search"
            autoComplete="off"
            className="pl-8"
            value={query}
            onChange={event => onQuery(event.target.value)}
            placeholder={t('Pages.Office.Search.Placeholder')}
          />
        </div>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t('Pages.Office.Panel.Unavailable')}
        </p>
      )}
      {canReadOrders && (
        <PanelList
          id="office-waiting"
          title={t('Pages.Office.Panel.Waiting')}
          total={waiting?.length ?? null}
          empty={t(
            filter
              ? 'Pages.Office.Search.NoMatch'
              : 'Pages.Office.Panel.WaitingEmpty'
          )}
          className="max-h-60 shrink-0 lg:max-h-[38%]"
        >
          {shownWaiting.map(orderRow)}
        </PanelList>
      )}
      {others.length > 0 && (
        <PanelList
          id="office-found"
          title={t('Pages.Office.Panel.Found')}
          total={others.length}
          empty=""
          className="max-h-48 shrink-0"
        >
          {others.map(orderRow)}
        </PanelList>
      )}
      <PanelList
        id="office-entered"
        title={t('Pages.Office.Panel.Entered')}
        total={competitors?.length ?? null}
        empty={t(
          filter
            ? 'Pages.Office.Search.NoMatch'
            : 'Pages.Office.Panel.EnteredEmpty'
        )}
        className="max-h-80 lg:max-h-none lg:min-h-0 lg:flex-1"
      >
        {shownCompetitors.map(item => (
          <CompetitorRow
            key={item.id}
            item={item}
            current={
              view.kind === 'competitor' && view.competitorId === item.id
            }
            timezone={timezone}
            onSelect={onCompetitor}
          />
        ))}
      </PanelList>
    </aside>
  );
}

function PanelList({
  id,
  title,
  total,
  empty,
  className,
  children,
}: {
  id: string;
  title: string;
  /** null while loading. */
  total: number | null;
  empty: string;
  className: string;
  children: ReactNode[];
}) {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby={id}
      className={cn('flex min-h-0 flex-col', className)}
    >
      <h2
        id={id}
        className="flex items-center justify-between gap-2 px-2 pb-1 text-sm font-semibold text-ink"
      >
        {title}
        {total !== null && (
          <Badge variant="secondary" className="tabular-nums">
            {total}
          </Badge>
        )}
      </h2>
      {total === null ? (
        <p className="px-2 text-sm text-ink-muted">
          {t('Pages.Office.Loading')}
        </p>
      ) : children.length === 0 ? (
        <p className="px-2 text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="min-h-0 overflow-y-auto">{children}</ul>
      )}
    </section>
  );
}

const CompetitorRow = memo(function CompetitorRow({
  item,
  current,
  timezone,
  onSelect,
}: {
  item: OfficeListedCompetitor;
  current: boolean;
  timezone: string;
  onSelect: (competitorId: number) => void;
}) {
  return (
    // Off-screen rows are not laid out, so an event with thousands stays fast.
    <li className="[contain-intrinsic-size:auto_44px] [content-visibility:auto]">
      <button
        type="button"
        aria-current={current || undefined}
        className={cn(ROW, current && 'bg-sunk')}
        onClick={() => onSelect(item.id)}
      >
        <span className="flex justify-between gap-2">
          <span className="truncate font-medium text-ink">
            {fullName(item) || item.registration}
          </span>
          <span className="shrink-0">{item.className}</span>
        </span>
        <span className="flex justify-between gap-2 text-xs text-ink-muted tabular-nums">
          <span className="truncate">
            {[item.registration, item.card].filter(Boolean).join(' · ')}
          </span>
          {item.startTime && (
            <span className="shrink-0">{clock(item.startTime, timezone)}</span>
          )}
        </span>
      </button>
    </li>
  );
});

/** One order as a button; also used on the home screen. */
export function OrderRow({
  order,
  due,
  current = false,
  locale,
  onSelect,
}: {
  order: DeskOrder;
  due: number;
  current?: boolean;
  locale: string;
  onSelect: (order: DeskOrder) => void;
}) {
  const { t } = useTranslation();
  const people = orderPeople(order);
  const needsCard =
    'items' in order &&
    order.items.some(item => item.cardRental && item.card === null);
  return (
    <li>
      <button
        type="button"
        aria-current={current || undefined}
        className={cn(ROW, current && 'bg-sunk')}
        onClick={() => onSelect(order)}
      >
        <span className="flex justify-between gap-2">
          <span className="truncate font-medium text-ink">
            {people[0]?.name ?? contactName(order)}
            {people.length > 1 && ` +${people.length - 1}`}
          </span>
          <span className="shrink-0 tabular-nums">
            {due === 0
              ? t('Pages.Office.Entries.Paid')
              : formatMinor(due, order.currency, locale)}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-ink-muted tabular-nums">
          {needsCard && (
            <CreditCard
              role="img"
              aria-label={t('Pages.Office.Order.NeedsCard')}
              className="size-3.5 shrink-0"
            />
          )}
          <span className="truncate">
            {[...new Set(people.map(person => person.className))].join(', ')}
            {' · '}
            {order.paymentReference}
          </span>
        </span>
      </button>
    </li>
  );
}
