import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  translate: vi.fn(),
  statusUpdate: vi.fn(),
  paidUpdate: vi.fn(),
  processOrder: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
  loading: false,
  entries: [] as unknown[],
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({
    data: { entryOrdersByEvent: state.entries },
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
  useParams: () => ({ eventId: 'event' }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: unknown) => {
      state.translate(key, options);
      return typeof options === 'object' &&
        options !== null &&
        'status' in options
        ? `${key}:${String((options as { status: unknown }).status)}`
        : key;
    },
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks', () => ({
  useEvent: () => ({
    event: { name: 'Sprint <Cup>', date: '2026-12-04', location: 'Brno' },
  }),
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
  ConfirmDialog: ({
    open,
    title,
    confirmText,
    onConfirm,
    onOpenChange,
  }: {
    open: boolean;
    title: string;
    confirmText: string;
    onConfirm: () => void;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        <button onClick={onConfirm}>{confirmText}</button>
        <button onClick={() => onOpenChange(false)}>close</button>
      </div>
    ) : null,
}));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useRefreshEntryPaymentQueries: () => vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/stores/auth/session-manager', () => ({
  getDeviceMetadata: () => ({ deviceId: 'browser-device' }),
}));
vi.mock('@/pages/Event/Entries/EntryItemsTable', () => ({
  EntryItemsTable: ({ items }: { items: Array<{ lastname: string }> }) => (
    <div data-testid="items">{items.map(i => i.lastname).join(',')}</div>
  ),
}));
vi.mock('@/utils', () => ({ toast: state.toast }));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onSelect,
    disabled,
    asChild,
  }: {
    children: ReactNode;
    onSelect?: () => void;
    disabled?: boolean;
    asChild?: boolean;
  }) =>
    asChild ? (
      <>{children}</>
    ) : (
      <button disabled={disabled} onClick={onSelect}>
        {children}
      </button>
    ),
}));

import { EventEntriesManagePage } from '@/pages/Event/Entries/EventEntriesManagePage';

const A = 'Pages.Event.EntriesManage.Actions.';
const C = 'Pages.Event.EntriesManage.Columns.';

function item(id: number, lastname: string, card: number | null = 123) {
  return {
    id,
    classId: 1,
    firstname: 'Eva',
    lastname,
    registration: `REG${id}`,
    birthYear: 2000,
    organisation: 'SK Brno',
    license: null,
    note: null,
    card,
    cardRental: false,
    startTime: '2026-12-04T10:00:00Z',
    fee: 100,
    cardRentalFee: null,
    competitorId: null,
    actionKey: 'NEW_ENTRY',
    previousValue: null,
    class: { id: 1, name: 'H21' },
  };
}

function order(
  id: string,
  status: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    id,
    eventId: 'event',
    status,
    paid: false,
    paymentCount: 0,
    paymentMethod: 'QR_PAYMENT',
    paymentReference: `26000000${id}`,
    userId: null,
    contactEmail: `${id}@test.invalid`,
    contactFirstname: 'Contact',
    contactLastname: `Last${id}`,
    totalAmount: 100,
    currency: 'CZK',
    createdAt: '2026-11-01T08:00:00Z',
    updatedAt: '2026-11-01T08:00:00Z',
    items: [item(Number(id), `Runner${id}`)],
    ...overrides,
  };
}

const createObjectURL = vi.fn(() => 'blob:x');
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  state.loading = false;
  state.entries = [
    order('1', 'RECEIVED', { totalAmount: 300 }),
    order('2', 'APPROVED', { paid: true, paymentMethod: 'CASH' }),
    order('3', 'PROCESSED', { paid: true, totalAmount: 50 }),
    order('4', 'CANCELLED'),
    order('5', 'RECEIVED', { items: [item(5, 'NoCard', null)] }),
  ];
  state.statusUpdate.mockResolvedValue({});
  state.paidUpdate.mockResolvedValue({});
  state.processOrder.mockResolvedValue({});
  state.refetch.mockResolvedValue({});
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('EventEntriesManagePage', () => {
  it('renders the heading, a sortable table and hides cancelled orders by default', () => {
    render(<EventEntriesManagePage />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Event.EntriesManage.Title',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('260000001')).toBeInTheDocument();
    expect(screen.queryByText('260000004')).not.toBeInTheDocument();
    // Paid state is shown as text with an icon, never colour only.
    expect(
      screen.getAllByText('Pages.Event.EntriesManage.Paid.Yes').length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText('Pages.Event.EntriesManage.Paid.No').length
    ).toBeGreaterThan(0);
  });

  it('shows the promo discount of an order without the code', () => {
    state.entries = [
      order('1', 'RECEIVED', {
        totalAmount: 0,
        promoCode: 'SECRET100',
        promoPercent: 100,
        promoDiscountAmount: 200,
      }),
      order('2', 'RECEIVED', {
        promoCode: 'UNUSED',
        promoPercent: 100,
        promoDiscountAmount: 0,
      }),
    ];
    render(<EventEntriesManagePage />);
    expect(screen.getAllByText('PromoCodes.Applied')).toHaveLength(1);
    expect(screen.queryByText(/SECRET100/)).not.toBeInTheDocument();
    expect(state.translate).toHaveBeenCalledWith('PromoCodes.Applied', {
      percent: '100',
      amount: expect.stringContaining('200'),
    });
  });

  it('filters by search query and status visibility', () => {
    render(<EventEntriesManagePage />);
    fireEvent.change(
      screen.getByLabelText('Pages.Event.EntriesManage.Filters.SearchLabel'),
      { target: { value: 'runner2' } }
    );
    expect(screen.getByText('260000002')).toBeInTheDocument();
    expect(screen.queryByText('260000001')).not.toBeInTheDocument();
    fireEvent.change(
      screen.getByLabelText('Pages.Event.EntriesManage.Filters.SearchLabel'),
      { target: { value: '' } }
    );
    fireEvent.click(
      screen.getByLabelText(
        'Pages.Event.EntriesManage.Filters.ShowStatus:Pages.Event.EntriesManage.Status.CANCELLED'
      )
    );
    expect(screen.getByText('260000004')).toBeInTheDocument();
    expect(
      JSON.parse(
        window.localStorage.getItem(
          'orienteerfeed:entry-orders:status-visibility:event'
        ) ?? '{}'
      )
    ).toMatchObject({ CANCELLED: true });
  });

  it('restores stored status visibility', () => {
    window.localStorage.setItem(
      'orienteerfeed:entry-orders:status-visibility:event',
      JSON.stringify({ PROCESSED: false })
    );
    render(<EventEntriesManagePage />);
    expect(screen.queryByText('260000003')).not.toBeInTheDocument();
  });

  it('sorts by every column in both directions', { timeout: 30000 }, () => {
    render(<EventEntriesManagePage />);
    const keys = [
      'PaymentReference',
      'Contact',
      'Items',
      'Total',
      'Paid',
      'PaymentMethod',
      'Created',
      'Status',
    ];
    for (const key of keys) {
      const header = screen.getByRole('columnheader', {
        name: new RegExp(`${C}${key}$`),
      });
      fireEvent.click(within(header).getByRole('button'));
      expect(header).toHaveAttribute('aria-sort', 'ascending');
      fireEvent.click(within(header).getByRole('button'));
      expect(header).toHaveAttribute('aria-sort', 'descending');
    }
    const refs = screen
      .getAllByText(/^26000000\d$/)
      .map(element => element.textContent);
    // Descending by status: PROCESSED before APPROVED before RECEIVED.
    expect(refs[0]).toBe('260000003');
  });

  it('collapses and expands the items of an order', () => {
    render(<EventEntriesManagePage />);
    const toggle = screen.getAllByRole('button', {
      name: `${A}CollapseItems`,
    })[0] as HTMLElement;
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(
      screen.getAllByRole('button', { name: `${A}ExpandItems` })[0]
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('approves, processes and rejects orders', async () => {
    render(<EventEntriesManagePage />);
    fireEvent.click(screen.getAllByRole('button', { name: `${A}Approve` })[0]!);
    await waitFor(() =>
      expect(state.statusUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          variables: { entryId: '1', status: 'APPROVED' },
        })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: `${A}Process` }));
    await waitFor(() =>
      expect(state.processOrder).toHaveBeenCalledWith({
        variables: { entryId: '2' },
      })
    );
    await waitFor(() => expect(state.toast).toHaveBeenCalled());

    fireEvent.click(screen.getAllByRole('button', { name: `${A}Reject` })[0]!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'Pages.Event.EntriesManage.RejectDialog.ConfirmButton',
      })
    );
    await waitFor(() =>
      expect(state.statusUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          variables: { entryId: '1', status: 'REJECTED' },
        })
      )
    );

    fireEvent.click(screen.getAllByRole('button', { name: `${A}Cancel` })[0]!);
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'close',
      })
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('blocks approval while a competitor has no card and explains why', () => {
    render(<EventEntriesManagePage />);
    const blocked = screen
      .getAllByRole('button', { name: new RegExp(`${A}Approve`) })
      .find(button => button.hasAttribute('disabled'));
    expect(blocked).toBeDefined();
    expect(
      within(blocked as HTMLElement).getByText(
        `${A}ApproveBlockedByMissingCard`
      )
    ).toBeInTheDocument();
  });

  it('reports a failed processing request', async () => {
    state.processOrder.mockRejectedValue(new Error('boom'));
    render(<EventEntriesManagePage />);
    fireEvent.click(screen.getByRole('button', { name: `${A}Process` }));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'boom', variant: 'error' })
      )
    );
  });

  it('prints all orders into a branded print window', () => {
    const doc = {
      open: vi.fn(),
      write: vi.fn(),
      close: vi.fn(),
    };
    const popup = { document: doc, focus: vi.fn(), print: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    render(<EventEntriesManagePage />);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.EntriesManage.Export.PrintAll',
      })
    );
    const html = String(doc.write.mock.calls[0]?.[0]);
    expect(html).toContain('Sprint &lt;Cup&gt;');
    expect(html).toContain('Runner1');
    expect(html).toContain('tabular-nums');
    expect(popup.print).toHaveBeenCalled();
  });

  it('does nothing when the print window is blocked', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(<EventEntriesManagePage />);
    expect(() =>
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Pages.Event.EntriesManage.Export.PrintAll',
        })
      )
    ).not.toThrow();
  });

  it('exports processed entries in both formats', () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(<EventEntriesManagePage />);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.EntriesManage.Export.CsosUnifiedFormat',
      })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.EntriesManage.Export.ProcessedItemsCsv',
      })
    );
    expect(click).toHaveBeenCalledTimes(2);
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });

  it('marks an unpaid order as paid', async () => {
    render(<EventEntriesManagePage />);
    fireEvent.click(
      screen.getAllByRole('button', { name: `${A}MarkPaid` })[0]!
    );
    await waitFor(() =>
      expect(state.paidUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          variables: expect.objectContaining({ entryId: '1', paid: true }),
        })
      )
    );
  });

  it('pages through orders', () => {
    state.entries = Array.from({ length: 30 }, (_, index) =>
      order(String(index + 10), 'RECEIVED')
    );
    render(<EventEntriesManagePage />);
    expect(screen.getAllByText(/^2600000\d+$/)).toHaveLength(25);
  });
});
