import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { CombinedGraphQLErrors } from '@apollo/client';
import { IDBFactory } from 'fake-indexeddb';
import type { OfficeTransactionInput } from '@repo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en/translation.json';

const entryClass = vi.hoisted(
  () =>
    (
      id: number,
      name: string,
      slots: { id: number; startTime: string }[],
      more: Record<string, unknown> = {}
    ) => ({
      id,
      name,
      startMode: 'StartList',
      slots,
      birthYearFrom: null,
      birthYearTo: null,
      availableCount: 2,
      isFull: false,
      fee: { amount: 350, currencyCode: 'CZK' },
      ...more,
    })
);
const enqueue = vi.hoisted(() => vi.fn());
const office = vi.hoisted(() => ({
  availability: {} as Record<string, unknown>,
  methods: [] as { type: string; displayName: null }[],
  competitors: [] as unknown[],
  orders: {} as Record<string, unknown>,
  search: undefined as unknown,
  qrPayment: null as unknown,
  currency: 'CZK' as string | null,
  pending: 0,
  refetch: vi.fn(),
  createTransaction: vi.fn(),
  mutate: vi.fn(),
  refundLimitMinor: null as number | null,
  allowed: (() => true) as (permission: string) => boolean,
}));

vi.mock('@apollo/client/react', async importOriginal => ({
  ...(await importOriginal<typeof import('@apollo/client/react')>()),
  useMutation: (document: { definitions: { name?: { value: string } }[] }) => [
    (options: { variables: unknown }) =>
      office.mutate(document.definitions[0]?.name?.value, options.variables),
    {},
  ],
}));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({
    event: { name: 'Test Event', timezone: 'Europe/Prague' },
    loading: false,
  }),
}));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    loading: false,
    error: null,
    roles: ['OWNER'],
    organizationId: null,
    can: (permission: string) => office.allowed(permission),
  }),
}));
vi.mock('@/hooks/useOfflineSync', () => ({
  useOfflineSync: () => ({
    ready: true,
    journal: { deviceId: 'web-test' },
    enqueue,
    retryNow: vi.fn(),
    indicator: {
      state: 'ONLINE_SYNCED',
      severity: 'ok',
      values: { pending: office.pending, conflicts: 0, rejected: 0 },
    },
  }),
}));
vi.mock('@/pages/Event/Office/useOfficeData', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/pages/Event/Office/useOfficeData')
  >()),
  useOfficeSearch: (_eventId: string, q: string) => ({
    refetch: office.refetch,
    data: q.trim().length >= 2 ? office.search : undefined,
  }),
  useOfficeCompetitors: (_eventId: string, enabled: boolean) => ({
    competitors: enabled ? office.competitors : null,
    error: null,
    refetch: office.refetch,
  }),
  useOfficeOrders: (_eventId: string, enabled: boolean) => ({
    orders: enabled ? office.orders : null,
    error: null,
    refetch: office.refetch,
  }),
  useOfficeQrPayment: (_eventId: string, entryId: string | null) => ({
    qrPayment: entryId ? office.qrPayment : null,
    loading: false,
    error: null,
  }),
  useCreateOfficeTransaction: () => office.createTransaction,
  useEventCashdeskSettings: (_eventId: string, enabled: boolean) =>
    enabled
      ? {
          eventId: 'event',
          currency: 'CZK',
          refundLimitMinor: office.refundLimitMinor,
        }
      : null,
  useCashdeskSessions: () => ({ data: [], error: null }),
  useEventCurrency: () => ({ currency: office.currency, loading: false }),
}));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useEventEntryAvailability: () => ({
    data: office.availability,
    error: null,
    refetch: office.refetch,
  }),
  useEventEntryPaymentMethods: () => ({ data: office.methods }),
}));
vi.mock('@/pages/Event/Entries/registration.hooks', () => ({
  useClubSearch: () => ({ data: [], isFetching: false }),
  useRegistrationLookup: () => ({ data: undefined, isFetching: false }),
}));
vi.mock('@/stores/auth/auth-store', () => ({
  useUser: () => ({ id: 7, email: 'a@example.test' }),
}));
vi.mock('react-i18next', async () => {
  const { translate } = await import('../../utils/translate');
  return {
    useTranslation: () => ({
      t: translate,
      i18n: { language: 'en', resolvedLanguage: 'en' },
    }),
  };
});
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ eventId: 'event' }),
  useBlocker: () => ({ status: 'idle' }),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/molecules', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/molecules')>()),
  ConnectionIndicator: () => <div>sync</div>,
}));

import { EventOfficePage } from '@/pages/Event/Office/EventOfficePage';

const page = en.Pages.Office;
const form = en.Pages.Event.Entries.Form;

const balance = {
  status: 'PROCESSED',
  contactFirstname: 'Jana',
  contactLastname: 'Nováková',
  currency: 'CZK',
  totalMinor: 35_000,
  receivedMinor: 0,
  outstandingMinor: 35_000,
  refundedMinor: 0,
  legacyPaid: false,
};
const item = {
  id: 1,
  competitorId: 11 as number | null,
  actionKey: 'NEW_ENTRY',
  firstname: 'Jana',
  lastname: 'Nováková',
  registration: 'ABC1234',
  organisation: 'ABC',
  className: 'D21',
  card: 8_123_456 as number | null,
  cardRental: false,
  startTime: '2026-12-16T09:00:00.000Z' as string | null,
};
const unpaid = {
  ...balance,
  id: 'en1',
  paymentReference: '4711',
  createdAt: '2026-12-15T09:00:00.000Z',
  items: [item],
};
const waiting = {
  ...unpaid,
  id: 'en2',
  paymentReference: '4712',
  contactFirstname: 'Ota',
  contactLastname: 'Horák',
  status: 'RECEIVED',
  items: [
    { ...item, id: 2, competitorId: null, lastname: 'Horák', firstname: 'Ota' },
  ],
};
const competitor = {
  id: 11,
  firstname: 'Jana',
  lastname: 'Nováková',
  registration: 'ABC1234',
  organisation: 'ABC',
  classId: 3,
  className: 'D21',
  card: 8_123_456,
  bibNumber: 42,
  startTime: '2026-12-16T09:00:00.000Z',
  status: 'Inactive',
};
const qrPayment = (amount: number) => ({
  payload: `SPD*1.0*AM:${amount}`,
  bankAccountIban: 'CZ6508000000192000145399',
  bankAccountName: 'Test club',
  amount,
  currency: 'CZK',
  paymentReference: '9001',
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const fill = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const without =
  (...permissions: string[]) =>
  (permission: string) =>
    !permissions.includes(permission);
const commands = (type: string) =>
  enqueue.mock.calls
    .map(([command]) => command as { commandType: string; payload: unknown })
    .filter(command => command.commandType === type);
const lastInput = () =>
  office.createTransaction.mock.lastCall?.[0] as OfficeTransactionInput;
const refusal = (code: string) =>
  new CombinedGraphQLErrors({
    errors: [{ message: 'refused', extensions: { code } }],
  });

async function openCashdesk() {
  fill(/Opening cash/, '500');
  click(page.Cashdesk.Open);
  await screen.findByText(page.Cashdesk.Opened);
}

async function addRunner(className = /^D21/) {
  click(className);
  fill(form.Firstname, 'Petra');
  fill(form.Lastname, 'Malá');
  fill(form.BirthYear, '1995');
  fill(form.Card, '8200300');
  click(page.Cart.Add);
  await screen.findByText('Malá Petra');
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  // A fresh browser profile per test: the pending transaction is durable.
  vi.stubGlobal('indexedDB', new IDBFactory());
  Object.assign(office, {
    availability: {
      classes: [
        entryClass(3, 'D21', [
          { id: 1, startTime: '2026-12-16T09:10:00.000Z' },
          { id: 2, startTime: '2026-12-16T09:12:00.000Z' },
        ]),
        entryClass(4, 'H21', [], { isFull: true, availableCount: 0 }),
        entryClass(5, 'H10', [], { startTimeRequired: false }),
      ],
      entryActions: [
        { key: 'CARD_RENTAL', enabled: true, price: 30 },
        { key: 'CLASS_CHANGE', enabled: true, price: 50 },
        { key: 'START_TIME_CHANGE', enabled: true, price: 0 },
        { key: 'CARD_CHANGE', enabled: false, price: 20 },
        { key: 'NAME_CHANGE', enabled: false, price: null },
      ],
      registrationFeeDiscounts: [],
      currency: { code: 'CZK' },
      entriesOpenAt: '2020-01-01T00:00:00.000Z',
      entriesCloseAt: null,
    },
    methods: [
      { type: 'CASH', displayName: null },
      { type: 'QR_PAYMENT', displayName: null },
    ],
    competitors: [competitor],
    orders: {
      waiting: [waiting],
      unpaid: [unpaid],
      recent: [],
      rentalCards: [7_001],
    },
    search: undefined,
    qrPayment: null,
    currency: 'CZK',
    pending: 0,
    refundLimitMinor: null,
    allowed: without(),
  });
  office.refetch.mockResolvedValue({});
  office.mutate.mockResolvedValue({ data: {} });
  office.createTransaction.mockResolvedValue({
    entryId: 'en9',
    competitorIds: [90],
    paymentReference: '9001',
    currency: 'CZK',
    totalMinor: 35_000,
    qrPayment: qrPayment(350),
  });
  let n = 0;
  enqueue.mockImplementation(async () => ({ commandId: `cmd-${++n}` }));
});

describe('checks of a new entry', () => {
  const duplicate = page.Duplicate;
  const entries = () =>
    within(
      screen.getByRole('region', { name: page.Cart.Title })
    ).queryAllByRole('listitem');

  it('refuses a registration and a card that somebody has', async () => {
    render(<EventOfficePage />);
    click(/^D21/);
    fill(form.Firstname, 'Petra');
    fill(form.Lastname, 'Malá');
    fill(form.Registration, 'ABC1234');
    fill(form.Card, '8200300');
    expect(
      screen.getByText(
        /ABC1234 is already entered: Nováková Jana, D21 \(entered/
      )
    ).toBeInTheDocument();
    click(page.Cart.Add);
    expect(entries()).toHaveLength(0);

    fill(form.Registration, 'ABC9501');
    fill(form.Card, '8123456');
    expect(
      screen.getByText(/8123456 is already used by Nováková Jana/)
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(duplicate.Confirm)).not.toBeInTheDocument();
    click(page.Cart.Add);
    expect(entries()).toHaveLength(0);
  });

  it('adds the same person again only after a confirmation', async () => {
    render(<EventOfficePage />);
    await addRunner();
    click(/^H10/);
    fill(form.Firstname, 'Petra');
    fill(form.Lastname, 'Mala');
    fill(form.BirthYear, '1995');
    expect(
      screen.getByText(/same name is already here: Malá Petra, D21 \(in this/)
    ).toBeInTheDocument();
    click(page.Cart.Add);
    expect(entries()).toHaveLength(1);
    fireEvent.click(screen.getByLabelText(duplicate.Confirm));
    click(page.Cart.Add);
    await waitFor(() => expect(entries()).toHaveLength(2));
  });

  it('offers only free rental cards', async () => {
    render(<EventOfficePage />);
    click(/^D21/);
    fireEvent.click(screen.getByLabelText(/rented from the organizer/i));
    expect(screen.getByLabelText(form.Card)).toHaveValue('7001');
    expect(screen.getByLabelText(form.Card).tagName).toBe('SELECT');
  });

  it('asks before the transaction is discarded', async () => {
    render(<EventOfficePage />);
    await addRunner();
    click(page.Cart.Clear);
    click(page.Cart.Keep);
    expect(entries()).toHaveLength(1);
    click(page.Cart.Clear);
    click(page.Cart.Discard);
    await waitFor(() => expect(entries()).toHaveLength(0));
  });
});

describe('access', () => {
  it('shows the cash desk staff nothing before the cash desk opens', async () => {
    office.allowed = without('cashdesk.optional');
    render(<EventOfficePage />);
    expect(screen.getByText(page.Gate)).toBeInTheDocument();
    expect(screen.queryByText(page.Panel.Entered)).not.toBeInTheDocument();
    await openCashdesk();
    expect(screen.getByText(page.Panel.Entered)).toBeInTheDocument();
    expect(commands('cashdesk.session.open')[0]?.payload).toMatchObject({
      currency: 'CZK',
      openingMinor: 50_000,
    });
  });

  it('lets a director work without a cash desk but not with cash', async () => {
    render(<EventOfficePage />);
    expect(screen.getByText(page.Strip.Without)).toBeInTheDocument();
    await addRunner();
    click(page.Cart.Pay);
    expect(await screen.findByText(page.Payment.NoCash)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: page.Payment.CashReceived })
    ).not.toBeInTheDocument();
    expect(lastInput().cashdeskSessionClientId).toBeNull();
  });

  it('refuses a user without an office permission', () => {
    office.allowed = () => false;
    render(<EventOfficePage />);
    expect(screen.getByRole('alert')).toHaveTextContent(page.NoAccess);
  });

  it('asks for a currency before the cash desk can open', () => {
    office.allowed = without('cashdesk.optional');
    office.currency = null;
    render(<EventOfficePage />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      page.Cashdesk.NoCurrency
    );
  });

  it('does not close the cash desk over an open transaction', async () => {
    office.allowed = without('cashdesk.optional');
    render(<EventOfficePage />);
    await openCashdesk();
    await addRunner();
    click(page.Cashdesk.Title);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/Counted cash/), {
      target: { value: '500' },
    });
    expect(dialog.getByText(page.Cashdesk.CloseBlocked)).toBeInTheDocument();
    expect(
      dialog.getByRole('button', { name: page.Cashdesk.Close })
    ).toBeDisabled();
  });
});

describe('side panel', () => {
  it('filters the waiting orders and everybody entered together', async () => {
    render(<EventOfficePage />);
    const panel = within(
      screen.getByRole('complementary', { name: page.Panel.Title })
    );
    expect(panel.getByText('Horák Ota')).toBeInTheDocument();
    expect(panel.getByText('Nováková Jana')).toBeInTheDocument();
    fill(page.Panel.Search, 'novakova');
    await waitFor(() =>
      expect(panel.queryByText('Horák Ota')).not.toBeInTheDocument()
    );
    expect(panel.getByText('Nováková Jana')).toBeInTheDocument();
  });

  it('adds orders found by the server', async () => {
    office.search = {
      competitors: [],
      entries: [
        {
          ...balance,
          id: 'en7',
          paymentReference: '4777',
          competitors: [
            { firstname: 'Eva', lastname: 'Stará', className: 'D21' },
          ],
        },
      ],
    };
    render(<EventOfficePage />);
    fill(page.Panel.Search, '4777');
    expect(
      await screen.findByText('Stará Eva', undefined, { timeout: 2000 })
    ).toBeInTheDocument();
  });
});

describe('transaction', () => {
  it('enters a runner by a quick action and takes cash with the change', async () => {
    render(<EventOfficePage />);
    click(page.Cashdesk.Open);
    await screen.findByRole('dialog');
    await openCashdesk();
    await addRunner();
    click(page.Cart.Pay);

    expect(
      await screen.findByRole('img', { name: /QR code for the payment/ })
    ).toBeInTheDocument();
    expect(lastInput()).toEqual({
      eventId: 'event',
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      cashdeskSessionClientId: expect.any(String),
      feeWaived: false,
      changes: [],
      entries: [
        {
          classId: 3,
          firstname: 'Petra',
          lastname: 'Malá',
          birthYear: 1995,
          card: 8_200_300,
          cardRental: false,
          startTime: '2026-12-16T09:10:00.000Z',
        },
      ],
    });
    expect(screen.getByText(page.Cart.Empty)).toBeInTheDocument();

    fill(/Cash received \(/, '300');
    expect(screen.getByText(/50\.00 is missing/)).toBeInTheDocument();
    expect(button(page.Payment.CashReceived)).toBeDisabled();
    fill(/Cash received \(/, '500');
    expect(screen.getByText(/Return .*150\.00/)).toBeInTheDocument();
    click(page.Payment.CashReceived);
    await waitFor(() =>
      expect(commands('payment.record')[0]).toMatchObject({
        aggregateId: 'en9',
        payload: { method: 'CASH', amountMinor: 35_000, currency: 'CZK' },
      })
    );
    expect(await screen.findByText(page.Home.Quick)).toBeInTheDocument();
  });

  it('confirms a QR payment of the whole amount', async () => {
    render(<EventOfficePage />);
    await addRunner();
    click(page.Cart.Pay);
    fireEvent.click(
      await screen.findByRole('button', { name: page.Payment.QrReceived })
    );
    await waitFor(() =>
      expect(commands('payment.record')[0]?.payload).toMatchObject({
        method: 'QR',
        amountMinor: 35_000,
        cashdeskSessionClientId: null,
      })
    );
  });

  it('puts an entry and a change of the class into one transaction', async () => {
    render(<EventOfficePage />);
    await addRunner();
    click(/Nováková Jana.*ABC1234 · 8123456/);
    fill(/^Class/, '5');
    expect(
      screen.queryByLabelText(new RegExp(form.StartTime))
    ).not.toBeInTheDocument();
    click(page.Cart.Add);
    expect(await screen.findByText(/Class: H10/)).toBeInTheDocument();
    expect(screen.getByText(/400\.00/)).toBeInTheDocument();
    click(page.Cart.Pay);
    await waitFor(() => expect(office.createTransaction).toHaveBeenCalled());
    expect(lastInput().entries).toHaveLength(1);
    expect(lastInput().changes).toEqual([{ competitorId: 11, classId: 5 }]);
  });

  it('needs neither a start time nor a card before the draw', async () => {
    render(<EventOfficePage />);
    click(/^H10/);
    expect(screen.getByText(page.Entry.BeforeDraw)).toBeInTheDocument();
    fill(form.Firstname, 'Petra');
    fill(form.Lastname, 'Malá');
    fill(form.BirthYear, '1995');
    click(page.Cart.Add);
    await screen.findByText('Malá Petra');
    click(page.Cart.Pay);
    await waitFor(() => expect(office.createTransaction).toHaveBeenCalled());
    expect(lastInput().entries?.[0]).not.toHaveProperty('card');
    expect(lastInput().entries?.[0]).not.toHaveProperty('startTime');
  });

  it('says what is missing in the entry form', async () => {
    render(<EventOfficePage />);
    click(page.Home.NewEntry);
    click(page.Cart.Add);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      page.Entry.ClassRequired
    );
    fill(page.Columns.Class, '3');
    expect(screen.getByRole('alert')).toHaveTextContent(
      page.Entry.CardRequired
    );
    expect(screen.getByRole('option', { name: 'H21 (full)' })).toBeDisabled();
  });

  it('waives the fee and asks for no payment', async () => {
    office.createTransaction.mockResolvedValue({
      entryId: 'en9',
      competitorIds: [90],
      paymentReference: '9001',
      currency: 'CZK',
      totalMinor: 0,
      qrPayment: null,
    });
    render(<EventOfficePage />);
    await addRunner();
    fireEvent.click(screen.getByLabelText(page.Cart.Waive));
    click(page.Cart.SaveFree);
    expect(await screen.findByText(/reference 9001/)).toBeInTheDocument();
    expect(lastInput().feeWaived).toBe(true);
    expect(screen.getByText(page.Home.Quick)).toBeInTheDocument();
  });

  it('cannot be paid without cash and QR', async () => {
    office.methods = [{ type: 'CASH', displayName: null }];
    render(<EventOfficePage />);
    await addRunner();
    expect(screen.getByText(page.Cart.NotPayable)).toBeInTheDocument();
    expect(button(page.Cart.Pay)).toBeDisabled();
    fireEvent.click(screen.getByLabelText(page.Cart.Waive));
    expect(button(page.Cart.SaveFree)).toBeEnabled();
  });

  it('hides waiving from the cash desk staff', async () => {
    office.allowed = without('cashdesk.optional');
    render(<EventOfficePage />);
    await openCashdesk();
    await addRunner();
    expect(screen.queryByLabelText(page.Cart.Waive)).not.toBeInTheDocument();
  });

  it('sends the contact only when it is filled in and valid', async () => {
    render(<EventOfficePage />);
    await addRunner();
    fill(page.Cart.ContactEmail, 'nope');
    expect(button(page.Cart.Pay)).toBeDisabled();
    fill(page.Cart.ContactEmail, 'petra@example.test');
    click(page.Cart.Pay);
    await waitFor(() => expect(office.createTransaction).toHaveBeenCalled());
    expect(lastInput().contact).toEqual({ email: 'petra@example.test' });
  });

  it('keeps the request id for a repeat and the items after a refusal', async () => {
    office.createTransaction.mockRejectedValue(new Error('Failed to fetch'));
    render(<EventOfficePage />);
    await addRunner();
    click(page.Cart.Pay);
    expect(
      await screen.findByText(page.TransactionErrors.UNKNOWN)
    ).toBeInTheDocument();
    const first = lastInput().requestId;
    office.createTransaction.mockRejectedValue(refusal('SLOT_TAKEN'));
    click(page.Cart.Pay);
    expect(
      await screen.findByText(page.TransactionErrors.SLOT_TAKEN)
    ).toBeInTheDocument();
    expect(lastInput().requestId).toBe(first);
    expect(screen.getByText('Malá Petra')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(page.Cart.Waive));
    click(page.Cart.SaveFree);
    await waitFor(() =>
      expect(office.createTransaction).toHaveBeenCalledTimes(3)
    );
    expect(lastInput().requestId).not.toBe(first);
  });

  it('does not replace an unconfirmed transaction by a changed cart and shows it without a reload', async () => {
    office.createTransaction.mockRejectedValue(new Error('Failed to fetch'));
    render(<EventOfficePage />);
    await addRunner();
    click(page.Cart.Pay);
    expect(
      await screen.findByText(page.TransactionErrors.UNKNOWN)
    ).toBeInTheDocument();
    // The recovery banner is there at once, not only after a reload.
    expect(await screen.findByText(page.Pending.Message)).toBeInTheDocument();
    const calls = office.createTransaction.mock.calls.length;
    const key = lastInput().requestId;

    // Changing the cart (here: waiving the fee) must not send a new transaction.
    fireEvent.click(screen.getByLabelText(page.Cart.Waive));
    click(page.Cart.SaveFree);
    expect(await screen.findByText(page.Pending.Blocked)).toBeInTheDocument();
    expect(office.createTransaction).toHaveBeenCalledTimes(calls);

    // The original transaction stays retryable with its key.
    office.createTransaction.mockResolvedValue({
      entryId: 'en9',
      competitorIds: [90],
      paymentReference: '9001',
      currency: 'CZK',
      totalMinor: 35_000,
      qrPayment: qrPayment(350),
    });
    click(page.Pending.Retry);
    await waitFor(() =>
      expect(office.createTransaction).toHaveBeenCalledTimes(calls + 1)
    );
    expect(lastInput().requestId).toBe(key);
  });

  it('survives a lost response and a reload: the retry reuses the key and shows the original result', async () => {
    office.createTransaction.mockRejectedValue(new Error('Failed to fetch'));
    const first = render(<EventOfficePage />);
    await addRunner();
    click(page.Cart.Pay);
    expect(
      await screen.findByText(page.TransactionErrors.UNKNOWN)
    ).toBeInTheDocument();
    const key = lastInput().requestId;
    const sent = JSON.stringify({ ...lastInput(), requestId: undefined });
    // The server committed, the browser never got the response, the page reloads.
    first.unmount();

    office.createTransaction.mockResolvedValue({
      entryId: 'en9',
      competitorIds: [90],
      paymentReference: '9001',
      currency: 'CZK',
      totalMinor: 35_000,
      qrPayment: qrPayment(350),
    });
    render(<EventOfficePage />);
    expect(await screen.findByText(page.Pending.Message)).toBeInTheDocument();
    click(page.Pending.Retry);
    await waitFor(() =>
      expect(office.createTransaction).toHaveBeenCalledTimes(2)
    );
    expect(lastInput().requestId).toBe(key);
    expect(JSON.stringify({ ...lastInput(), requestId: undefined })).toBe(sent);
    await waitFor(() =>
      expect(screen.queryByText(page.Pending.Message)).not.toBeInTheDocument()
    );
  });

  it('forgets the pending transaction after a definite refusal and does not show it again', async () => {
    office.createTransaction.mockRejectedValue(refusal('SLOT_TAKEN'));
    const first = render(<EventOfficePage />);
    await addRunner();
    click(page.Cart.Pay);
    expect(
      await screen.findByText(page.TransactionErrors.SLOT_TAKEN)
    ).toBeInTheDocument();
    first.unmount();
    render(<EventOfficePage />);
    await screen.findByText(page.Title);
    expect(screen.queryByText(page.Pending.Message)).not.toBeInTheDocument();
  });

  it('is locked after the entry deadline with the reason', () => {
    office.availability.entriesCloseAt = '2020-02-01T00:00:00.000Z';
    render(<EventOfficePage />);
    expect(
      screen.getByText(page.Window.CLOSED, { exact: false })
    ).toBeInTheDocument();
    expect(button(page.Home.NewEntry)).toBeDisabled();
  });
});

describe('competitor', () => {
  it('changes a card for free through the journal', async () => {
    render(<EventOfficePage />);
    click(/Nováková Jana.*ABC1234 · 8123456/);
    click(page.Change.FreeCard);
    fireEvent.change(await screen.findByLabelText(page.Card.NewCard), {
      target: { value: '8999999' },
    });
    click(page.Card.Confirm);
    await waitFor(() =>
      expect(enqueue).toHaveBeenCalledWith({
        organizationId: null,
        actorId: 7,
        commandType: 'card.assign',
        aggregateId: 'si:8999999',
        payload: {
          competitorId: 11,
          transponderId: 'si:8999999',
          origin: 'OFFICE',
        },
      })
    );
  });

  it('offers no class and start change after the start', () => {
    office.competitors = [{ ...competitor, status: 'Active' }];
    render(<EventOfficePage />);
    click(/Nováková Jana.*ABC1234 · 8123456/);
    expect(screen.getByText(page.Change.Started)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Class/)).not.toBeInTheDocument();
  });
});

describe('order from the application', () => {
  it('is approved, processed and paid', async () => {
    office.qrPayment = qrPayment(350);
    render(<EventOfficePage />);
    click(/Horák Ota/);
    click(page.Order.Process);
    expect(
      await screen.findByRole('button', { name: page.Payment.QrReceived })
    ).toBeInTheDocument();
    expect(office.mutate.mock.calls).toEqual([
      ['EntryOrderStatusUpdate', { entryId: 'en2', status: 'APPROVED' }],
      ['EntryOrderProcess', { entryId: 'en2' }],
    ]);
  });

  it('waits for the rental card', async () => {
    office.orders.waiting = [
      { ...waiting, items: [{ ...item, card: null, cardRental: true }] },
    ];
    render(<EventOfficePage />);
    fireEvent.click(screen.getByRole('button', { name: /4712/ }));
    expect(button(page.Order.Process)).toBeDisabled();
    fireEvent.change(
      screen.getByRole('combobox', { name: page.Order.NeedsCard }),
      { target: { value: '7001' } }
    );
    click(page.Order.AssignCard);
    await waitFor(() =>
      expect(office.mutate).toHaveBeenCalledWith('AssignEntryItemRentalCard', {
        entryItemId: 1,
        cardNumber: 7001,
      })
    );
  });

  it('needs a start time when the class was drawn since', () => {
    office.orders.waiting = [
      {
        ...waiting,
        items: [{ ...item, competitorId: null, startTime: null }],
      },
    ];
    render(<EventOfficePage />);
    fireEvent.click(screen.getByRole('button', { name: /4712/ }));
    expect(
      screen.getByText(page.Order.NeedsStart, { exact: false })
    ).toBeInTheDocument();
    expect(button(page.Order.Process)).toBeDisabled();
  });

  it('is rejected only after a confirmation', async () => {
    render(<EventOfficePage />);
    click(/Horák Ota/);
    click(page.Order.Reject);
    const dialog = within(await screen.findByRole('alertdialog'));
    expect(office.mutate).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: page.Order.Reject }));
    await waitFor(() =>
      expect(office.mutate).toHaveBeenCalledWith('EntryOrderStatusUpdate', {
        entryId: 'en2',
        status: 'REJECTED',
      })
    );
  });

  it('cannot be processed without entries.update', () => {
    office.allowed = without('entries.update');
    render(<EventOfficePage />);
    click(/Horák Ota/);
    expect(button(page.Order.Process)).toBeDisabled();
    expect(button(page.Order.Reject)).toBeDisabled();
  });
});

describe('synchronization', () => {
  it('does not offer a recorded payment again and reads the balances after it', async () => {
    office.qrPayment = qrPayment(350);
    const view = render(<EventOfficePage />);
    const openOrder = () =>
      within(screen.getByRole('region', { name: page.Home.Unpaid })).getByRole(
        'button',
        { name: /4711/ }
      );
    fireEvent.click(openOrder());
    click(page.Collect.Title);
    fireEvent.click(
      await screen.findByRole('button', { name: page.Payment.QrReceived })
    );
    office.pending = 1;
    expect(await screen.findByText(page.Home.UnpaidEmpty)).toBeInTheDocument();
    view.rerender(<EventOfficePage />);

    office.refetch.mockClear();
    office.orders = { ...office.orders, unpaid: [] };
    office.pending = 0;
    view.rerender(<EventOfficePage />);
    await waitFor(() => expect(office.refetch).toHaveBeenCalled());
    expect(screen.getByText(page.Home.UnpaidEmpty)).toBeInTheDocument();
  });
});

describe('refund', () => {
  const paid = { ...unpaid, receivedMinor: 35_000, outstandingMinor: 0 };
  const show = (order: Record<string, unknown> = paid) => {
    office.orders = {
      waiting: [],
      unpaid: [],
      recent: [order],
      rentalCards: [],
    };
    render(<EventOfficePage />);
    fireEvent.click(screen.getByRole('button', { name: /4711/ }));
  };

  it('is not offered before money arrived', () => {
    show(unpaid);
    expect(
      screen.queryByRole('button', { name: page.Refund.Open })
    ).not.toBeInTheDocument();
  });

  it('needs a reason and at most the received amount', async () => {
    show();
    click(page.Refund.Open);
    const confirm = await screen.findByRole('button', {
      name: page.Refund.Confirm,
    });
    expect(confirm).toBeDisabled();
    fill(page.Refund.Reason, 'Did not start');
    expect(confirm).toBeEnabled();
    fill(/Returned amount/, '350.01');
    expect(confirm).toBeDisabled();
    fill(/Returned amount/, '200');
    // No cash desk is open, so only the transfer can be recorded.
    expect(
      screen.getByRole('option', { name: page.Method.CASH })
    ).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Receipt correction/));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(commands('payment.compensate')[0]).toMatchObject({
        aggregateId: 'en1',
        payload: {
          entryId: 'en1',
          kind: 'CORRECTION',
          method: 'QR',
          amountMinor: 20_000,
          currency: 'CZK',
          reason: 'Did not start',
          cashdeskSessionClientId: null,
        },
      })
    );
    expect(await screen.findByText(/Refund of .*4711/)).toBeInTheDocument();
  });

  it('offers a cash desk operator the rest of the event limit', async () => {
    office.allowed = without('payments.refund');
    office.refundLimitMinor = 20_000;
    show({ ...paid, receivedMinor: 30_000, refundedMinor: 5_000 });
    expect(screen.getByText(/at most .*200\.00 per entry/)).toBeInTheDocument();
    click(page.Refund.Open);
    expect(await screen.findByLabelText(/Returned amount/)).toHaveValue(
      '150.00'
    );
    fill(page.Refund.Reason, 'Did not start');
    fill(/Returned amount/, '150.01');
    expect(button(page.Refund.Confirm)).toBeDisabled();
  });

  it.each([
    ['no limit is set', null, 0],
    ['the limit is used up', 20_000, 20_000],
  ])('is disabled for a cash desk operator when %s', (_, limit, used) => {
    office.allowed = without('payments.refund');
    office.refundLimitMinor = limit;
    show({ ...paid, refundedMinor: used });
    expect(button(page.Refund.Open)).toBeDisabled();
  });

  it('is disabled without a refund permission', () => {
    office.allowed = without('payments.refund', 'payments.refund.limited');
    show();
    expect(button(page.Refund.Open)).toBeDisabled();
  });
});
