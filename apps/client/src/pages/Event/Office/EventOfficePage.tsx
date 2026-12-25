import { useMutation } from '@apollo/client/react';
import type { OfficeContact, OfficeTransactionInput } from '@repo/shared';
import { useBlocker, useParams } from '@tanstack/react-router';
import { Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog, ConnectionIndicator } from '@/components/molecules';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CashdeskError, useCashdesk } from '@/hooks/useCashdesk';
import { useEvent } from '@/hooks/useEvent';
import { useEventAccess } from '@/hooks/useEventAccess';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import type { EventUiPermission } from '@/lib/event-access';
import { deskPeople } from '@/lib/office/duplicates';
import { formatMinor } from '@/lib/office/money';
import { loadRecentClasses, rememberClass } from '@/lib/office/recent-classes';
import {
  addToCart,
  entryWindow,
  toTransactionInput,
  type CartItem,
} from '@/lib/office/transaction';
import { useUser } from '@/stores/auth/auth-store';
import { EventManageLayout } from '@/templates/EventManageLayout';

import {
  useEventEntryAvailability,
  useEventEntryPaymentMethods,
} from '../Entries/entries.hooks';
import {
  ASSIGN_ENTRY_ITEM_RENTAL_CARD,
  ENTRY_ORDER_PROCESS,
  ENTRY_ORDER_STATUS_UPDATE,
  type AssignEntryItemRentalCardResponse,
  type AssignEntryItemRentalCardVariables,
  type EntryOrderProcessResponse,
  type EntryOrderProcessVariables,
  type EntryOrderStatusUpdateResponse,
  type EntryOrderStatusUpdateVariables,
} from '../Entries/entryOrders.gql';
import { PendingOfficeConflictError } from '@/lib/office/pending-transaction';
import { usePendingOfficeTransaction } from './usePendingOfficeTransaction';
import { CardChangeDialog } from './CardChangeDialog';
import { CashdeskPanel } from './CashdeskPanel';
import { CashdeskSessions } from './CashdeskSessions';
import {
  CollectPaymentDialog,
  type PaymentMethod,
} from './CollectPaymentDialog';
import {
  dueMinor,
  fullName,
  officeErrorKey,
  type DeskOrder,
  type DuePayment,
  type OfficeView,
} from './office-view';
import { OfficeCartPanel } from './OfficeCartPanel';
import { OfficeCompetitorPanel } from './OfficeCompetitorPanel';
import { OfficeEntryForm } from './OfficeEntryForm';
import { OfficeHome } from './OfficeHome';
import { OfficeOrderPanel } from './OfficeOrderPanel';
import { OfficePaymentPanel } from './OfficePaymentPanel';
import { OfficeSidePanel } from './OfficeSidePanel';
import { RefundDialog, type RefundValues } from './RefundDialog';
import {
  limitedRefundMinor,
  useCreateOfficeTransaction,
  type OfficeTransactionOutcome,
  useEventCashdeskSettings,
  useEventCurrency,
  useOfficeCompetitors,
  useOfficeOrders,
  useOfficeSearch,
  type OfficeBalance,
  type OfficeListedCompetitor,
} from './useOfficeData';

const SEARCH_DEBOUNCE_MS = 300;
/** Wait for the journal before a recorded payment is looked up on the server. */
const SETTLE_MS = 2_000;
const HOME: OfficeView = { kind: 'home' };

type Recorded = Readonly<Record<string, number>>;

/** Adds the amounts and drops the orders that end at zero. */
function addRecorded(recorded: Recorded, other: Recorded, sign: 1 | -1) {
  const next = { ...recorded };
  for (const [id, minor] of Object.entries(other)) {
    const sum = (next[id] ?? 0) + sign * minor;
    if (sum === 0) delete next[id];
    else next[id] = sum;
  }
  return next;
}

export function EventOfficePage() {
  const { eventId } = useParams({ from: '/events/$eventId/manage/office' });
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const user = useUser();
  const { event } = useEvent(eventId);
  const timezone = event?.timezone || 'UTC';
  const access = useEventAccess(eventId);
  const sync = useOfflineSync(eventId);
  const { currency } = useEventCurrency(eventId);
  const cashdesk = useCashdesk({ eventId, actorId: user?.id ?? null, sync });

  // Without loadable access data (offline) actions stay enabled: the server
  // and offline grants decide; a known missing permission disables them.
  const allowed = (permission: EventUiPermission) =>
    access.error !== null || access.can(permission);
  const withoutCashdesk = access.can('cashdesk.optional');
  const admitted =
    allowed('payments.collect') || withoutCashdesk || cashdesk.session !== null;
  const working = cashdesk.session !== null || withoutCashdesk;

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebounced(query),
      SEARCH_DEBOUNCE_MS
    );
    return () => window.clearTimeout(timer);
  }, [query]);

  const canReadOrders = allowed('payments.read');
  const canEnter = allowed('entries.create');
  const canCollect = sync.ready && allowed('payments.collect');
  const search = useOfficeSearch(eventId, working ? debounced : '');
  const competitors = useOfficeCompetitors(eventId, working);
  const orders = useOfficeOrders(eventId, working && canReadOrders);
  const availability = useEventEntryAvailability(eventId, working);
  const methods = useEventEntryPaymentMethods(eventId, working);
  const createTransaction = useCreateOfficeTransaction();
  const pendingTransaction = usePendingOfficeTransaction(
    eventId,
    user?.id ?? null
  );
  const [updateStatus] = useMutation<
    EntryOrderStatusUpdateResponse,
    EntryOrderStatusUpdateVariables
  >(ENTRY_ORDER_STATUS_UPDATE);
  const [processOrder] = useMutation<
    EntryOrderProcessResponse,
    EntryOrderProcessVariables
  >(ENTRY_ORDER_PROCESS);
  const [assignRentalCard] = useMutation<
    AssignEntryItemRentalCardResponse,
    AssignEntryItemRentalCardVariables
  >(ASSIGN_ENTRY_ITEM_RENTAL_CARD);

  const [view, setView] = useState<OfficeView>(HOME);
  const [cart, setCart] = useState<CartItem[]>([]);
  // The transaction is only in memory, so leaving the page would lose it.
  const leaving = useBlocker({
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname,
    disabled: cart.length === 0,
    enableBeforeUnload: cart.length > 0,
    withResolver: true,
  });
  // A new customer starts with an empty contact.
  const [customer, setCustomer] = useState(0);
  const [recentClasses, setRecentClasses] = useState(() =>
    loadRecentClasses(window.localStorage, eventId)
  );
  const [cashdeskOpen, setCashdeskOpen] = useState(false);
  const [collecting, setCollecting] = useState<OfficeBalance | null>(null);
  const [refunding, setRefunding] = useState<DeskOrder | null>(null);
  const [changingCard, setChangingCard] =
    useState<OfficeListedCompetitor | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Receipts of this device the balances from the server do not include yet.
  const [recorded, setRecorded] = useState<Recorded>({});

  const mainRef = useRef<HTMLDivElement>(null);
  const show = (next: OfficeView) => {
    setView(next);
    // The replaced screen took the focus with it.
    window.requestAnimationFrame(() => {
      const main = mainRef.current;
      if (!main) return;
      main.focus({ preventScroll: true });
      const { top } = main.getBoundingClientRect();
      if (top < 0 || top > window.innerHeight / 2) main.scrollIntoView();
    });
  };

  const refresh = () =>
    Promise.allSettled([
      orders.refetch(),
      competitors.refetch(),
      availability.refetch(),
      ...(debounced.trim() ? [search.refetch()] : []),
    ]);

  // Balances and cards change on the server only after the synchronization.
  const pending = sync.indicator.values.pending;
  const wasPending = useRef(false);
  const settle = useRef(async () => {});
  useEffect(() => {
    settle.current = async () => {
      await refresh();
      setRecorded(current => addRecorded(current, recorded, -1));
    };
  });
  useEffect(() => {
    if (pending > 0) {
      wasPending.current = true;
      return;
    }
    const synced = wasPending.current;
    wasPending.current = false;
    if (!working || (!synced && Object.keys(recorded).length === 0)) return;
    const timer = window.setTimeout(
      () => void settle.current(),
      synced ? 0 : SETTLE_MS
    );
    return () => window.clearTimeout(timer);
  }, [pending, recorded, working]);

  const describeServerError = (cause: unknown): string =>
    t(`Pages.Office.TransactionErrors.${officeErrorKey(cause)}`);
  const describeError = (cause: unknown): string => {
    if (cause instanceof CashdeskError)
      return t(`Pages.Office.Errors.${cause.code}`);
    return cause instanceof Error ? cause.message : String(cause);
  };

  // A cash desk operator returns money only up to the limit of the event.
  const refundLimited =
    !allowed('payments.refund') && access.can('payments.refund.limited');
  const cashdeskSettings = useEventCashdeskSettings(eventId, refundLimited);
  const refundableMinor = (order: OfficeBalance): number => {
    if (allowed('payments.refund')) return order.receivedMinor;
    return refundLimited ? limitedRefundMinor(order, cashdeskSettings) : 0;
  };
  const refundHint =
    refundLimited && cashdeskSettings
      ? cashdeskSettings.refundLimitMinor === null
        ? t('Pages.Office.Refund.NotAllowed')
        : t('Pages.Office.Refund.Allowed', {
            amount: formatMinor(
              cashdeskSettings.refundLimitMinor,
              cashdeskSettings.currency,
              locale
            ),
          })
      : null;

  const offers = (type: 'CASH' | 'QR_PAYMENT') =>
    methods.data?.some(method => method.type === type) ?? false;
  const cashIn = (orderCurrency: string) =>
    offers('CASH') && cashdesk.session?.currency === orderCurrency;

  const finish = (outcome: OfficeTransactionOutcome, items: CartItem[]) => {
    for (const item of items)
      if (item.kind === 'entry')
        setRecentClasses(
          rememberClass(window.localStorage, eventId, item.classId)
        );
    setCart([]);
    setCustomer(current => current + 1);
    setNotice(
      t('Pages.Office.Cart.Saved', { reference: outcome.paymentReference })
    );
    show(
      outcome.totalMinor > 0
        ? {
            kind: 'payment',
            payment: {
              entryId: outcome.entryId,
              paymentReference: outcome.paymentReference,
              currency: outcome.currency,
              dueMinor: outcome.totalMinor,
              qrPayment: outcome.qrPayment,
            },
          }
        : HOME
    );
    void refresh();
  };

  // Sends the transaction with a durable idempotency key. Only a definite
  // answer of the server ends the key; a lost response keeps it, so the retry
  // (also after a reload) returns the original result instead of a duplicate.
  const send = async (body: Omit<OfficeTransactionInput, 'requestId'>) => {
    const requestId = await pendingTransaction.begin(JSON.stringify(body));
    try {
      const outcome = await createTransaction({ ...body, requestId });
      await pendingTransaction.settle();
      return outcome;
    } catch (cause) {
      if (officeErrorKey(cause) !== 'UNKNOWN')
        await pendingTransaction.settle();
      // Places and start times may be gone; the forms show the current ones.
      void availability.refetch();
      throw cause;
    }
  };

  const submit = async (contact: OfficeContact, feeWaived: boolean) => {
    try {
      const outcome = await send(
        toTransactionInput(cart, {
          eventId,
          cashdeskSessionClientId: cashdesk.session?.sessionClientId ?? null,
          contact,
          feeWaived,
        })
      );
      finish(outcome, cart);
    } catch (cause) {
      // A changed cart never replaces an unconfirmed transaction: the earlier
      // one may be saved already, and a second one would be a duplicate.
      if (cause instanceof PendingOfficeConflictError) {
        setNotice(t('Pages.Office.Pending.Blocked'));
        return;
      }
      throw cause;
    }
  };

  const [retrying, setRetrying] = useState(false);
  const retryUnconfirmed = async () => {
    const stored = pendingTransaction.pending;
    if (!stored) return;
    setRetrying(true);
    try {
      const body = JSON.parse(stored.body) as Omit<
        OfficeTransactionInput,
        'requestId'
      >;
      finish(await send(body), []);
    } catch (cause) {
      setNotice(describeServerError(cause));
    } finally {
      setRetrying(false);
    }
  };

  const collect = async (
    order: Pick<OfficeBalance, 'id' | 'paymentReference' | 'currency'>,
    method: PaymentMethod,
    amountMinor: number
  ) => {
    await cashdesk.collect({
      entryId: order.id,
      paymentReference: order.paymentReference,
      method,
      amountMinor,
      currency: order.currency,
    });
    setRecorded(current =>
      addRecorded(current, { [order.id]: amountMinor }, 1)
    );
    setNotice(
      t('Pages.Office.Collect.Queued', {
        amount: formatMinor(amountMinor, order.currency, locale),
        reference: order.paymentReference,
      })
    );
    setCollecting(null);
    show(HOME);
  };

  const refund = async (
    order: OfficeBalance,
    { amountMinor, ...values }: RefundValues
  ) => {
    await cashdesk.refund({
      ...values,
      amountMinor,
      entryId: order.id,
      paymentReference: order.paymentReference,
      currency: order.currency,
    });
    // A corrected receipt is due again; a returned fee lowers the price.
    if (values.kind === 'CORRECTION')
      setRecorded(current =>
        addRecorded(current, { [order.id]: amountMinor }, -1)
      );
    setNotice(
      t('Pages.Office.Refund.Queued', {
        amount: formatMinor(amountMinor, order.currency, locale),
        reference: order.paymentReference,
      })
    );
    setRefunding(null);
  };

  const changeCard = async (
    competitor: OfficeListedCompetitor,
    cardNumber: number
  ) => {
    if (!user) throw new CashdeskError('NOT_SIGNED_IN');
    const transponderId = `si:${cardNumber}`;
    await sync.enqueue({
      organizationId: null,
      actorId: user.id,
      commandType: 'card.assign',
      aggregateId: transponderId,
      payload: {
        competitorId: competitor.id,
        transponderId,
        origin: 'OFFICE',
      },
    });
    setNotice(
      t('Pages.Office.Card.Queued', {
        name: fullName(competitor),
        card: cardNumber,
      })
    );
    setChangingCard(null);
  };

  const payOrder = (order: DeskOrder) => {
    const payment: DuePayment = {
      entryId: order.id,
      paymentReference: order.paymentReference,
      currency: order.currency,
      dueMinor: dueMinor(order, recorded),
    };
    show({ kind: 'payment', payment });
  };

  const process = async (order: DeskOrder) => {
    if (order.status === 'RECEIVED')
      await updateStatus({
        variables: { entryId: order.id, status: 'APPROVED' },
      });
    try {
      await processOrder({ variables: { entryId: order.id } });
    } finally {
      // Also after a failure: the order may be approved already.
      await refresh();
    }
    setNotice(
      t('Pages.Office.Order.Processed', { reference: order.paymentReference })
    );
    if (dueMinor(order, recorded) > 0) payOrder(order);
    else show(HOME);
  };

  const reject = async (order: DeskOrder) => {
    await updateStatus({
      variables: { entryId: order.id, status: 'REJECTED' },
    });
    setNotice(
      t('Pages.Office.Order.Rejected', { reference: order.paymentReference })
    );
    show(HOME);
    void refresh();
  };

  /** The newest known state of the order on the screen. */
  const current = (order: DeskOrder): DeskOrder =>
    [
      ...(orders.orders?.waiting ?? []),
      ...(orders.orders?.unpaid ?? []),
      ...(orders.orders?.recent ?? []),
      ...(search.data?.entries ?? []),
    ].find(item => item.id === order.id) ?? order;

  const cashdeskPanel = (
    <>
      <CashdeskPanel
        cashdesk={cashdesk}
        currency={currency}
        canOpen={allowed('payments.collect')}
        canClose={allowed('cashdesk.close')}
        ready={sync.ready}
        locale={locale}
        describeError={describeError}
        closeBlocked={
          cart.length > 0 ? t('Pages.Office.Cashdesk.CloseBlocked') : null
        }
        onDone={message => {
          setNotice(message);
          setCashdeskOpen(false);
          setView(HOME);
        }}
      />
      {canReadOrders && <CashdeskSessions eventId={eventId} locale={locale} />}
    </>
  );

  const places = availability.data ?? null;
  const people = deskPeople(
    cart,
    competitors.competitors ?? [],
    orders.orders?.waiting ?? []
  );
  const deskCurrency = places?.currency.code ?? currency ?? '';

  const renderView = () => {
    if (view.kind === 'entry' && places) {
      return (
        <OfficeEntryForm
          availability={places}
          cart={cart}
          people={people}
          rentalCards={orders.orders?.rentalCards ?? null}
          initialClassId={view.classId}
          timezone={timezone}
          locale={locale}
          onCancel={() => show(HOME)}
          onAdd={item => {
            setCart(items => addToCart(items, item));
            show(HOME);
          }}
        />
      );
    }
    if (view.kind === 'competitor') {
      const competitor = competitors.competitors?.find(
        item => item.id === view.competitorId
      );
      if (competitor) {
        return (
          <OfficeCompetitorPanel
            key={competitor.id}
            competitor={competitor}
            availability={places}
            cart={cart.filter(
              item => item.key !== `competitor-${competitor.id}`
            )}
            people={people.filter(
              person => person.competitorId !== competitor.id
            )}
            canChange={allowed('competitors.update') && canEnter}
            canChangeCard={sync.ready && allowed('competitors.cards.assign')}
            timezone={timezone}
            locale={locale}
            onCancel={() => show(HOME)}
            onAdd={item => {
              setCart(items => addToCart(items, item));
              show(HOME);
            }}
            onFreeCard={() => setChangingCard(competitor)}
          />
        );
      }
    }
    if (view.kind === 'order') {
      const order = current(view.order);
      return (
        <OfficeOrderPanel
          key={order.id}
          eventId={eventId}
          order={order}
          availability={places}
          rentalCards={orders.orders?.rentalCards ?? []}
          people={people.filter(person => person.orderId !== order.id)}
          recorded={recorded}
          canProcess={allowed('entries.update')}
          canEdit={access.roles.includes('OWNER')}
          canCollect={canCollect}
          refundableMinor={sync.ready ? refundableMinor(order) : 0}
          refundHint={refundHint}
          timezone={timezone}
          locale={locale}
          onBack={() => show(HOME)}
          onProcess={() => process(order)}
          onReject={() => reject(order)}
          onAssignCard={async (entryItemId, cardNumber) => {
            await assignRentalCard({ variables: { entryItemId, cardNumber } });
            await orders.refetch();
          }}
          onCollect={() => payOrder(order)}
          onRefund={() => setRefunding(order)}
          describeError={describeServerError}
        />
      );
    }
    if (view.kind === 'payment') {
      const { payment } = view;
      const order = {
        id: payment.entryId,
        paymentReference: payment.paymentReference,
        currency: payment.currency,
      };
      return (
        <OfficePaymentPanel
          key={payment.entryId}
          eventId={eventId}
          payment={payment}
          cashAvailable={cashIn(payment.currency)}
          canCollect={canCollect}
          locale={locale}
          onPaid={(method, amountMinor) => collect(order, method, amountMinor)}
          onOtherAmount={() =>
            setCollecting({
              ...order,
              status: 'PROCESSED',
              contactFirstname: '',
              contactLastname: '',
              totalMinor: payment.dueMinor,
              receivedMinor: 0,
              outstandingMinor: payment.dueMinor,
              refundedMinor: 0,
              legacyPaid: false,
            })
          }
          onLater={() => show(HOME)}
          describeError={describeError}
        />
      );
    }
    return (
      <OfficeHome
        eventId={eventId}
        availability={places}
        window={places ? entryWindow(places, Date.now()) : null}
        cart={cart}
        recentClasses={recentClasses}
        canEnter={canEnter}
        canSetUp={access.can('event.update')}
        unpaid={orders.orders?.unpaid ?? null}
        recent={orders.orders?.recent ?? null}
        canReadOrders={canReadOrders}
        recorded={recorded}
        timezone={timezone}
        locale={locale}
        onEntry={classId => show({ kind: 'entry', classId })}
        onOrder={order => show({ kind: 'order', order })}
      />
    );
  };

  return (
    <EventManageLayout eventId={eventId} active="office">
      <section className="space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-ink">
            {t('Pages.Office.Title')}
          </h1>
          <ConnectionIndicator
            indicator={sync.indicator}
            onRetry={sync.retryNow}
          />
        </header>

        {pendingTransaction.pending && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-raised px-3 py-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              {t('Pages.Office.Pending.Message')}
            </span>
            <Button
              size="sm"
              disabled={retrying}
              onClick={() => void retryUnconfirmed()}
            >
              {t('Pages.Office.Pending.Retry')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={retrying}
              onClick={() => void pendingTransaction.settle()}
            >
              {t('Pages.Office.Pending.Discard')}
            </Button>
          </div>
        )}

        {notice && (
          <p
            role="status"
            className="rounded-md border border-line bg-raised px-3 py-2 text-sm"
          >
            {notice}
          </p>
        )}

        {access.loading && !cashdesk.session ? (
          <p role="status" className="text-sm text-ink-muted">
            {t('Pages.Office.Loading')}
          </p>
        ) : !admitted ? (
          <p role="alert" className="text-sm">
            {t('Pages.Office.NoAccess')}
          </p>
        ) : !working ? (
          <div className="space-y-6">
            <p className="max-w-prose text-sm text-ink-muted">
              {t('Pages.Office.Gate')}
            </p>
            {cashdeskPanel}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised px-4 py-2.5">
              <p className="text-sm tabular-nums">
                {cashdesk.session
                  ? t('Pages.Office.Strip.Open', {
                      time: new Date(
                        cashdesk.session.openedAtMs
                      ).toLocaleTimeString(locale, {
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                      amount: formatMinor(
                        cashdesk.expectedMinor ?? 0,
                        cashdesk.session.currency,
                        locale
                      ),
                    })
                  : t('Pages.Office.Strip.Without')}
              </p>
              {(cashdesk.session || allowed('payments.collect')) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setCashdeskOpen(true)}
                >
                  <Wallet aria-hidden="true" />
                  {t(
                    cashdesk.session
                      ? 'Pages.Office.Cashdesk.Title'
                      : 'Pages.Office.Cashdesk.Open'
                  )}
                </Button>
              )}
            </div>
            {availability.error && (
              <p role="alert" className="text-sm text-destructive">
                {t('Pages.Office.PlacesUnavailable')}
              </p>
            )}
            <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)_20rem]">
              <div
                ref={mainRef}
                tabIndex={-1}
                className="min-w-0 scroll-mt-20 outline-none lg:col-start-2 lg:row-start-1"
              >
                {renderView()}
              </div>
              <OfficeCartPanel
                key={customer}
                cart={cart}
                currency={deskCurrency}
                locale={locale}
                payable={offers('QR_PAYMENT') || cashIn(deskCurrency)}
                canWaive={withoutCashdesk}
                onRemove={key =>
                  setCart(items => items.filter(item => item.key !== key))
                }
                onClear={() => {
                  setCart([]);
                  setCustomer(number => number + 1);
                }}
                onSubmit={submit}
                describeError={describeServerError}
              />
              <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1 xl:row-span-1">
                <OfficeSidePanel
                  query={query}
                  onQuery={setQuery}
                  waiting={orders.orders?.waiting ?? null}
                  competitors={competitors.competitors}
                  found={search.data?.entries ?? null}
                  canReadOrders={canReadOrders}
                  failed={orders.error !== null || competitors.error !== null}
                  recorded={recorded}
                  view={view}
                  timezone={timezone}
                  locale={locale}
                  onOrder={order => show({ kind: 'order', order })}
                  onCompetitor={competitorId =>
                    show({ kind: 'competitor', competitorId })
                  }
                />
              </div>
            </div>
          </>
        )}
      </section>

      <Dialog open={cashdeskOpen} onOpenChange={setCashdeskOpen}>
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('Pages.Office.Cashdesk.Title')}</DialogTitle>
            <DialogDescription>
              {t('Pages.Office.Cashdesk.Description')}
            </DialogDescription>
          </DialogHeader>
          {cashdeskPanel}
        </DialogContent>
      </Dialog>
      <CollectPaymentDialog
        entry={collecting}
        cashAvailable={collecting !== null && cashIn(collecting.currency)}
        onCancel={() => setCollecting(null)}
        onConfirm={async (method, amountMinor) => {
          if (collecting) await collect(collecting, method, amountMinor);
        }}
        describeError={describeError}
      />
      {refunding && (
        <RefundDialog
          key={refunding.id}
          entry={refunding}
          maxMinor={refundableMinor(refunding)}
          drawerMinor={
            cashdesk.session?.currency === refunding.currency
              ? cashdesk.expectedMinor
              : null
          }
          locale={locale}
          onCancel={() => setRefunding(null)}
          onConfirm={values => refund(refunding, values)}
          describeError={describeError}
        />
      )}
      <CardChangeDialog
        competitor={changingCard}
        people={people}
        onCancel={() => setChangingCard(null)}
        onConfirm={async cardNumber => {
          if (changingCard) await changeCard(changingCard, cardNumber);
        }}
        describeError={describeError}
      />
      <ConfirmDialog
        open={leaving.status === 'blocked'}
        onOpenChange={open => {
          if (!open) leaving.reset?.();
        }}
        title={t('Pages.Office.Cart.DiscardTitle')}
        description={t('Pages.Office.Cart.DiscardText')}
        confirmText={t('Pages.Office.Cart.Discard')}
        cancelText={t('Pages.Office.Cart.Keep')}
        variant="destructive"
        onConfirm={() => leaving.proceed?.()}
      />
    </EventManageLayout>
  );
}
