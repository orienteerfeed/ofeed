import type { EventEntryAvailability } from '@repo/shared';
import { Link } from '@tanstack/react-router';
import { UserPlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { formatMinor } from '@/lib/office/money';
import { QUICK_CLASS_LIMIT } from '@/lib/office/recent-classes';
import {
  freePlaces,
  freeSlots,
  type CartItem,
  type EntryWindow,
} from '@/lib/office/transaction';
import { PATHNAMES } from '@/lib/paths/pathnames';

import { clock } from '../StartList/start-list.utils';
import { dueMinor, type DeskOrder } from './office-view';
import { OrderRow } from './OfficeSidePanel';
import type { OfficeOrder } from './useOfficeData';

export const PANEL = 'rounded-xl border border-line bg-raised p-4';

export interface OfficeHomeProps {
  eventId: string;
  availability: EventEntryAvailability | null;
  window: EntryWindow | null;
  cart: readonly CartItem[];
  /** Class ids used last at this desk. */
  recentClasses: readonly number[];
  canEnter: boolean;
  canSetUp: boolean;
  /** null while loading or without the permission. */
  unpaid: OfficeOrder[] | null;
  recent: OfficeOrder[] | null;
  canReadOrders: boolean;
  recorded: Readonly<Record<string, number>>;
  timezone: string;
  locale: string;
  onEntry: (classId: number | null) => void;
  onOrder: (order: DeskOrder) => void;
}

/** Quick actions, open payments and free places. */
export function OfficeHome({
  eventId,
  availability,
  window: entryWindow,
  cart,
  recentClasses,
  canEnter,
  canSetUp,
  unpaid,
  recent,
  canReadOrders,
  recorded,
  timezone,
  locale,
  onEntry,
  onOrder,
}: OfficeHomeProps) {
  const { t } = useTranslation();
  const classes = availability?.classes ?? [];
  const open = canEnter && entryWindow === 'OPEN';
  const rank = (id: number) => {
    const index = recentClasses.indexOf(id);
    return index < 0 ? recentClasses.length : index;
  };
  // The classes used last come first, the others fill the rest.
  const quick = classes
    .filter(item => freePlaces(item, cart) > 0)
    .sort((a, b) => rank(a.id) - rank(b.id))
    .slice(0, QUICK_CLASS_LIMIT);
  const stillUnpaid = (unpaid ?? []).filter(
    order => dueMinor(order, recorded) > 0
  );

  return (
    <div className="space-y-4">
      {canEnter && (
        <section aria-labelledby="office-quick" className={PANEL}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="office-quick" className="text-lg font-semibold">
              {t('Pages.Office.Home.Quick')}
            </h2>
            <Button
              disabled={!open || quick.length === 0}
              onClick={() => onEntry(null)}
            >
              <UserPlus aria-hidden="true" />
              {t('Pages.Office.Home.NewEntry')}
            </Button>
          </div>
          {entryWindow !== null && entryWindow !== 'OPEN' ? (
            <p role="status" className="mt-3 text-sm text-ink-muted">
              {t(`Pages.Office.Window.${entryWindow}`)}{' '}
              {canSetUp && (
                <Link
                  {...PATHNAMES.eventSettings(eventId)}
                  className="font-medium text-ink underline"
                >
                  {t('Pages.Office.Window.Settings')}
                </Link>
              )}
            </p>
          ) : classes.length > 0 && quick.length === 0 ? (
            <p role="status" className="mt-3 text-sm text-ink-muted">
              {t('Pages.Office.Home.AllFull')}
            </p>
          ) : (
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {quick.map(item => {
                const slot = freeSlots(item, cart)[0];
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={!open}
                      className="flex h-full w-full flex-col items-start gap-0.5 rounded-lg border border-line p-3 text-left hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      onClick={() => onEntry(item.id)}
                    >
                      <span className="text-base font-bold text-ink">
                        {item.name}
                      </span>
                      <span className="text-sm tabular-nums">
                        {formatMinor(
                          Math.round((item.fee?.amount ?? 0) * 100),
                          availability?.currency.code ?? '',
                          locale
                        )}
                      </span>
                      <span className="text-xs text-ink-muted tabular-nums">
                        {item.unlimited
                          ? t('Pages.Office.Home.Unlimited')
                          : t('Pages.Office.Home.Free', {
                              free: freePlaces(item, cart),
                            })}
                        {slot && ` · ${clock(slot, timezone)}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {canReadOrders && (
        <div className="grid gap-4 xl:grid-cols-2">
          <OrderList
            id="office-unpaid"
            title={t('Pages.Office.Home.Unpaid')}
            empty={t('Pages.Office.Home.UnpaidEmpty')}
            orders={unpaid === null ? null : stillUnpaid}
            recorded={recorded}
            locale={locale}
            onOrder={onOrder}
          />
          <OrderList
            id="office-recent"
            title={t('Pages.Office.Home.Recent')}
            empty={t('Pages.Office.Home.RecentEmpty')}
            orders={recent}
            recorded={recorded}
            locale={locale}
            onOrder={onOrder}
          />
        </div>
      )}

      {classes.length > 0 && (
        <section aria-labelledby="office-places" className={PANEL}>
          <h2 id="office-places" className="text-lg font-semibold">
            {t('Pages.Office.Home.Places')}
          </h2>
          <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-4 gap-y-1 text-sm">
            {classes.map(item => {
              const free = freePlaces(item, cart);
              return (
                <li
                  key={item.id}
                  className="flex justify-between gap-2 border-b border-line py-1"
                >
                  <span className="truncate">{item.name}</span>
                  <span
                    className={`tabular-nums ${free === 0 ? 'text-ink-muted' : 'font-semibold text-ink'}`}
                  >
                    {free === 0
                      ? t('Pages.Office.Home.Full')
                      : item.unlimited
                        ? t('Pages.Office.Home.Unlimited')
                        : free}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function OrderList({
  id,
  title,
  empty,
  orders,
  recorded,
  locale,
  onOrder,
}: {
  id: string;
  title: string;
  empty: string;
  orders: OfficeOrder[] | null;
  recorded: Readonly<Record<string, number>>;
  locale: string;
  onOrder: (order: DeskOrder) => void;
}) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby={id} className={PANEL}>
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {orders === null || orders.length === 0 ? (
        <p className="mt-2 text-sm text-ink-muted">
          {orders === null ? t('Pages.Office.Loading') : empty}
        </p>
      ) : (
        <ul className="-mx-2 mt-2 max-h-72 overflow-y-auto">
          {orders.map(order => (
            <OrderRow
              key={order.id}
              order={order}
              due={dueMinor(order, recorded)}
              locale={locale}
              onSelect={onOrder}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
