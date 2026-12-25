import type { EventEntryAvailability } from '@repo/shared';
import { Link } from '@tanstack/react-router';
import { Check, Undo2, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/molecules';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { findDuplicates, type DeskPerson } from '@/lib/office/duplicates';
import { formatMinor } from '@/lib/office/money';
import { PATHNAMES } from '@/lib/paths/pathnames';

import { clock } from '../StartList/start-list.utils';
import {
  contactName,
  dueMinor,
  fullName,
  orderPeople,
  type DeskOrder,
} from './office-view';
import { DuplicateList } from './DuplicateList';
import { PANEL } from './OfficeHome';
import type { OfficeOrderItem } from './useOfficeData';

const STATUSES = [
  'RECEIVED',
  'APPROVED',
  'PROCESSED',
  'REJECTED',
  'CANCELLED',
] as const;

export interface OfficeOrderPanelProps {
  eventId: string;
  order: DeskOrder;
  availability: EventEntryAvailability | null;
  rentalCards: readonly number[];
  /** Everybody else, to find repeated entries. */
  people: readonly DeskPerson[];
  recorded: Readonly<Record<string, number>>;
  canProcess: boolean;
  /** Only the owner may edit the order in "Manage entries". */
  canEdit: boolean;
  canCollect: boolean;
  refundableMinor: number;
  refundHint: string | null;
  timezone: string;
  locale: string;
  onBack: () => void;
  onProcess: () => Promise<void>;
  onReject: () => Promise<void>;
  onAssignCard: (itemId: number, card: number) => Promise<void>;
  onCollect: () => void;
  onRefund: () => void;
  describeError: (cause: unknown) => string;
}

/** One order: what is in it, its approval and its money. */
export function OfficeOrderPanel({
  eventId,
  order,
  availability,
  rentalCards,
  people,
  recorded,
  canProcess,
  canEdit,
  canCollect,
  refundableMinor,
  refundHint,
  timezone,
  locale,
  onBack,
  onProcess,
  onReject,
  onAssignCard,
  onCollect,
  onRefund,
  describeError,
}: OfficeOrderPanelProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const items = 'items' in order ? order.items : null;
  const waiting = order.status === 'RECEIVED' || order.status === 'APPROVED';
  const status = STATUSES.find(item => item === order.status);
  const due = dueMinor(order, recorded);
  const money = (minor: number) => formatMinor(minor, order.currency, locale);

  const lacksCard = (item: OfficeOrderItem) =>
    item.cardRental && item.card === null;
  // An order from before the draw has no start time for a drawn class.
  const lacksStart = (item: OfficeOrderItem) =>
    item.actionKey === 'NEW_ENTRY' &&
    item.competitorId === null &&
    item.startTime === null &&
    availability?.classes.some(
      entryClass =>
        entryClass.name === item.className &&
        entryClass.startMode === 'StartList' &&
        entryClass.startTimeRequired !== false
    ) === true;
  const blocked =
    items === null || items.some(item => lacksCard(item) || lacksStart(item));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
    } catch (cause) {
      setFailure(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="office-order-title"
      className={`${PANEL} space-y-4`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="office-order-title" className="text-lg font-semibold">
            {t('Pages.Office.Order.Title', {
              reference: order.paymentReference,
            })}
          </h2>
          <p className="text-sm text-ink-muted">
            {t('Pages.Office.Order.Contact', { name: contactName(order) })}
          </p>
        </div>
        {status && (
          <Badge variant={waiting ? 'outline' : 'secondary'}>
            {t(`Pages.Office.Order.Status.${status}`)}
          </Badge>
        )}
      </div>

      {items === null ? (
        <ul className="divide-y divide-line text-sm">
          {orderPeople(order).map(person => (
            <li
              key={`${person.name}${person.className}`}
              className="flex justify-between gap-3 py-2"
            >
              <span>{person.name}</span>
              <span>{person.className}</span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {items.map(item => (
            <li key={item.id} className="space-y-1.5 py-2">
              <div className="flex justify-between gap-3">
                <span className="font-medium text-ink">
                  {fullName(item) || item.registration}
                  {item.actionKey !== 'NEW_ENTRY' && (
                    <span className="ml-2 font-normal text-ink-muted">
                      {t(`Pages.Office.Change.Keys.${item.actionKey}`)}
                    </span>
                  )}
                </span>
                <span className="shrink-0">{item.className}</span>
              </div>
              <p className="text-xs text-ink-muted tabular-nums">
                {[
                  item.registration,
                  item.organisation,
                  item.startTime && clock(item.startTime, timezone),
                  item.card &&
                    t('Pages.Office.Change.Card', { card: item.card }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {lacksCard(item) && canProcess && (
                <RentalCardPicker
                  itemId={item.id}
                  cards={rentalCards}
                  disabled={busy}
                  onAssign={card => void run(() => onAssignCard(item.id, card))}
                />
              )}
              {waiting &&
                item.actionKey === 'NEW_ENTRY' &&
                item.competitorId === null && (
                  <DuplicateList
                    duplicates={findDuplicates(
                      { identity: item, card: item.card },
                      people,
                      new Date().getFullYear()
                    )}
                  />
                )}
              {lacksStart(item) && waiting && (
                <p role="status" className="text-sm text-ink">
                  {t('Pages.Office.Order.NeedsStart')}{' '}
                  {canEdit && (
                    <Link
                      {...PATHNAMES.eventEntryEdit(eventId, order.id)}
                      className="font-medium underline"
                    >
                      {t('Pages.Office.Order.Edit')}
                    </Link>
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <dl className="grid grid-cols-3 gap-3 border-t border-line pt-3 text-sm">
        {(
          [
            ['Total', order.totalMinor],
            ['Received', order.receivedMinor],
            ['Outstanding', due],
          ] as const
        ).map(([key, minor]) => (
          <div key={key}>
            <dt className="text-ink-muted">
              {t(`Pages.Office.Columns.${key}`)}
            </dt>
            <dd className="font-semibold text-ink tabular-nums">
              {money(minor)}
            </dd>
          </div>
        ))}
      </dl>
      {(recorded[order.id] ?? 0) !== 0 && (
        <p role="status" className="text-sm text-ink-muted">
          {t('Pages.Office.Order.Unsynchronized')}
        </p>
      )}
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      {refundHint && order.receivedMinor > 0 && (
        <p className="text-xs text-ink-muted">{refundHint}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={onBack}>
          {t('Pages.Office.Back')}
        </Button>
        {waiting && (
          <>
            <Button
              disabled={busy || !canProcess || blocked}
              onClick={() => void run(onProcess)}
            >
              <Check aria-hidden="true" />
              {t('Pages.Office.Order.Process')}
            </Button>
            <Button
              variant="destructive"
              disabled={busy || !canProcess}
              onClick={() => setRejecting(true)}
            >
              <X aria-hidden="true" />
              {t('Pages.Office.Order.Reject')}
            </Button>
          </>
        )}
        {order.receivedMinor > 0 && (
          <Button
            variant="outline"
            disabled={busy || refundableMinor < 1}
            onClick={onRefund}
          >
            <Undo2 aria-hidden="true" />
            {t('Pages.Office.Refund.Open')}
          </Button>
        )}
        {due > 0 && status !== 'REJECTED' && status !== 'CANCELLED' && (
          <Button
            variant={waiting ? 'outline' : 'default'}
            disabled={busy || !canCollect}
            onClick={onCollect}
          >
            <Wallet aria-hidden="true" />
            {t('Pages.Office.Collect.Title')}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title={t('Pages.Office.Order.RejectTitle')}
        description={t('Pages.Office.Order.RejectText', {
          reference: order.paymentReference,
        })}
        confirmText={t('Pages.Office.Order.Reject')}
        cancelText={t('Pages.Office.Cancel')}
        variant="destructive"
        onConfirm={() => {
          setRejecting(false);
          void run(onReject);
        }}
      />
    </section>
  );
}

function RentalCardPicker({
  itemId,
  cards,
  disabled,
  onAssign,
}: {
  itemId: number;
  cards: readonly number[];
  disabled: boolean;
  onAssign: (card: number) => void;
}) {
  const { t } = useTranslation();
  const [card, setCard] = useState('');
  const id = `office-rental-${itemId}`;
  if (cards.length === 0) {
    return (
      <p role="status" className="text-sm text-ink">
        {t('Pages.Office.Order.NoRentalCard')}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-sm">
        {t('Pages.Office.Order.NeedsCard')}
      </label>
      <NativeSelect
        id={id}
        className="w-36"
        value={card}
        onChange={event => setCard(event.target.value)}
      >
        <option value="" />
        {cards.map(number => (
          <option key={number} value={number}>
            {number}
          </option>
        ))}
      </NativeSelect>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled || !card}
        onClick={() => onAssign(Number(card))}
      >
        {t('Pages.Office.Order.AssignCard')}
      </Button>
    </div>
  );
}
