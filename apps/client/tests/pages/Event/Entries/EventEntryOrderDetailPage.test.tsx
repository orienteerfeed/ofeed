import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  loading: false,
  entry: null as null | Record<string, unknown>,
  search: {} as { access?: string },
  statusUpdate: vi.fn(),
  paidUpdate: vi.fn(),
  processOrder: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({
    data: state.entry ? { entryOrderById: state.entry } : undefined,
    loading: state.loading,
    error: undefined,
    refetch: state.refetch,
  }),
  useMutation: (doc: { loc?: { source: { body: string } } }) => {
    const body = doc.loc?.source.body ?? '';
    if (body.includes('mutation EntryOrderPaidUpdate'))
      return [state.paidUpdate];
    if (body.includes('mutation EntryOrderProcess'))
      return [state.processOrder];
    return [state.statusUpdate];
  },
}));
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ eventId: 'event', entryId: 'entry' }),
  useSearch: () => state.search,
  Link: ({
    children,
    'aria-label': ariaLabel,
  }: {
    children: ReactNode;
    'aria-label'?: string;
  }) => (
    <a href="#x" aria-label={ariaLabel}>
      {children}
    </a>
  ),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({
    active,
    children,
  }: {
    active: string;
    children: ReactNode;
  }) => <main data-section={active}>{children}</main>,
}));
vi.mock('@/components/molecules', () => ({
  BackLink: () => null,
  ConfirmDialog: ({
    open,
    confirmText,
    onConfirm,
  }: {
    open: boolean;
    confirmText: string;
    onConfirm: () => void;
  }) =>
    open ? (
      <div role="dialog">
        <button onClick={onConfirm}>{confirmText}</button>
      </div>
    ) : null,
}));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useRefreshEntryPaymentQueries: () => vi.fn().mockResolvedValue(undefined),
  useEntryPayments: () => ({ data: [] }),
}));
vi.mock('@/pages/Event/Entries/EntryPayerCard', () => ({
  EntryPayerCard: () => null,
}));
vi.mock('@/pages/Event/Entries/EntryPaymentLedger', () => ({
  EntryPaymentLedger: () => null,
}));
vi.mock('@/pages/Event/Entries/EntryItemsTable', () => ({
  EntryItemsTable: () => null,
}));
vi.mock('@/pages/Event/Entries/EntryPaymentSection', () => ({
  EntryPaymentSection: () => <div>payment-section</div>,
}));
vi.mock('@/pages/Event/Entries/EntrySettlementDownload', () => ({
  EntrySettlementDownload: () => <div>settlement</div>,
}));
vi.mock('@/components/molecules/EntryPaymentDeadline', () => ({
  EntryPaymentDeadline: () => null,
}));
vi.mock('qrcode.react', () => ({
  QRCodeCanvas: ({ 'aria-label': label }: { 'aria-label': string }) => (
    <canvas aria-label={label} />
  ),
}));
vi.mock('@/utils', () => ({ toast: state.toast }));
vi.mock('@/stores/auth/session-manager', () => ({
  getDeviceMetadata: () => ({ deviceId: 'browser-device' }),
}));

import { EventEntryOrderDetailPage } from '@/pages/Event/Entries/EventEntryOrderDetailPage';

const A = 'Pages.Event.EntriesManage.Actions.';

function makeEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'entry',
    eventId: 'event',
    status: 'RECEIVED',
    paid: false,
    paymentCount: 0,
    paymentMethod: 'QR_PAYMENT',
    paymentReference: '2600000001',
    contactEmail: 'anna@test.invalid',
    contactFirstname: 'Anna',
    contactLastname: 'Králová',
    totalAmount: 250,
    currency: 'CZK',
    createdAt: '2026-11-01T08:00:00Z',
    updatedAt: '2026-11-01T08:00:00Z',
    promoCode: 'CLUB10',
    promoPercent: 10,
    promoDiscountAmount: 25,
    items: [{ id: 1, card: 123 }],
    addOnItems: [
      {
        id: 'a1',
        serviceName: 'Parking',
        serviceDescription: 'Car park P1',
        quantity: 2,
        price: 50,
      },
    ],
    statusHistory: [
      {
        id: 'h1',
        status: 'RECEIVED',
        paymentState: null,
        createdAt: '2026-11-01T08:00:00Z',
        changedByName: 'Organizer',
      },
      {
        id: 'h2',
        status: null,
        paymentState: true,
        createdAt: '2026-11-01T09:00:00Z',
        changedByName: null,
      },
      {
        id: 'h3',
        status: null,
        paymentState: false,
        createdAt: '2026-11-01T10:00:00Z',
        changedByName: null,
      },
    ],
    qrPayment: null,
    event: {
      id: 'event',
      name: 'Mistrovství ČR ve sprintu',
      date: '2026-12-04T09:00:00Z',
      organizer: 'SK Žabovřesky',
      vatPayer: true,
      vatRate: 21,
      settlementEnabled: true,
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.loading = false;
  state.search = {};
  state.entry = makeEntry();
  state.statusUpdate.mockResolvedValue({});
  state.paidUpdate.mockResolvedValue({});
  state.processOrder.mockResolvedValue({});
  state.refetch.mockResolvedValue({});
});

describe('EventEntryOrderDetailPage', () => {
  it('shows a loading state', () => {
    state.loading = true;
    render(<EventEntryOrderDetailPage />);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('shows not found when the order is missing', () => {
    state.entry = null;
    render(<EventEntryOrderDetailPage />);
    expect(
      screen.getByText('Pages.Event.EntriesManage.Detail.NotFound')
    ).toBeInTheDocument();
  });

  it('renders the order summary, add-ons, promo, totals and history', () => {
    render(<EventEntryOrderDetailPage />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Mistrovství ČR ve sprintu',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('2600000001')).toBeInTheDocument();
    expect(screen.getByText('SK Žabovřesky')).toBeInTheDocument();
    expect(screen.getByText('Parking')).toBeInTheDocument();
    expect(screen.getByText('Car park P1')).toBeInTheDocument();
    expect(screen.getByText('CLUB10')).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.EntriesManage.Detail.Totals.VatPayer')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Pages.Event.EntriesManage.Detail.StatusHistory.PaymentMarked'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Pages.Event.EntriesManage.Detail.StatusHistory.PaymentUnmarked'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('payment-section')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Pages.Event.EntriesManage.Detail.QrCode.AriaLabel')
    ).toBeInTheDocument();
  });

  it('approves an order and confirms the toast', async () => {
    render(<EventEntryOrderDetailPage />);
    fireEvent.click(screen.getByRole('button', { name: `${A}Approve` }));
    await waitFor(() =>
      expect(state.statusUpdate).toHaveBeenCalledWith({
        variables: { entryId: 'entry', status: 'APPROVED' },
      })
    );
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
  });

  it('rejects an order after confirmation', async () => {
    render(<EventEntryOrderDetailPage />);
    fireEvent.click(screen.getByRole('button', { name: `${A}Reject` }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.EntriesManage.RejectDialog.ConfirmButton',
      })
    );
    await waitFor(() =>
      expect(state.statusUpdate).toHaveBeenCalledWith({
        variables: { entryId: 'entry', status: 'REJECTED' },
      })
    );
  });

  it('processes an approved order and reports errors', async () => {
    state.entry = makeEntry({ status: 'APPROVED', addOnItems: [] });
    state.processOrder.mockRejectedValue(new Error('nope'));
    render(<EventEntryOrderDetailPage />);
    expect(
      screen.getByText('Pages.Event.EntriesManage.Detail.AddOns.Empty')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: `${A}Cancel` }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: `${A}Process` }));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'nope', variant: 'error' })
      )
    );
  });

  it('marks a non-cash order as paid', async () => {
    render(<EventEntryOrderDetailPage />);
    fireEvent.click(screen.getByRole('button', { name: `${A}MarkPaid` }));
    await waitFor(() =>
      expect(state.paidUpdate).toHaveBeenCalledWith({
        variables: { entryId: 'entry', paid: true },
      })
    );
  });

  it('shows the event management only to organizers, not with a signed link', () => {
    state.entry = makeEntry({});
    const { unmount } = render(<EventEntryOrderDetailPage />);
    expect(screen.getByRole('main')).toHaveAttribute('data-section', 'entries');
    unmount();

    state.search = { access: 'token' };
    render(<EventEntryOrderDetailPage />);
    expect(screen.getByRole('main')).not.toHaveAttribute('data-section');
  });

  it('hides management actions for signed public access and shows settlement for processed orders', () => {
    state.search = { access: 'token' };
    state.entry = makeEntry({
      status: 'PROCESSED',
      paid: true,
      statusHistory: [],
      promoCode: null,
      event: {
        ...(makeEntry().event as Record<string, unknown>),
        organizer: null,
        vatPayer: false,
      },
    });
    render(<EventEntryOrderDetailPage />);
    expect(screen.queryByRole('button', { name: `${A}Reject` })).toBeNull();
    expect(screen.getByText('settlement')).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.EntriesManage.Detail.StatusHistory.Empty')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.EntriesManage.Detail.Totals.VatNotPayer')
    ).toBeInTheDocument();
  });
});
