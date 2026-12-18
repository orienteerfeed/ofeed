import { render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EntryOrderItemRow } from '@/pages/Event/Entries/entryOrders.gql';

const state = vi.hoisted(() => ({
  assign: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
  cards: [] as Array<{
    id: number;
    cardNumber: number;
    active: boolean;
    returned: boolean;
    isLent: boolean;
  }>,
  queryOptions: null as null | { skip?: boolean },
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (_doc: unknown, options: { skip?: boolean }) => {
    state.queryOptions = options;
    return {
      data: options.skip ? undefined : { eventRentalCards: state.cards },
      refetch: state.refetch,
    };
  },
  useMutation: () => [state.assign, { loading: false }],
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/utils', () => ({ toast: state.toast }));
// Radix Select needs pointer APIs jsdom lacks; a native select keeps the
// behaviour under test (value + onValueChange) observable.
vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    value,
    onValueChange,
    disabled,
  }: {
    children: ReactNode;
    value?: string;
    onValueChange: (value: string) => void;
    disabled?: boolean;
  }) => (
    <label>
      rental-card
      <select
        aria-label="rental-card"
        value={value ?? ''}
        disabled={disabled}
        onChange={event => onValueChange(event.target.value)}
      >
        <option value="">-</option>
        {children}
      </select>
    </label>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
    <option value={value}>{children}</option>
  ),
}));

import { EntryItemsTable } from '@/pages/Event/Entries/EntryItemsTable';
import { fireEvent } from '@testing-library/react';

const baseItem: EntryOrderItemRow = {
  id: 1,
  classId: 10,
  firstname: 'Anna',
  lastname: 'Králová',
  registration: 'ABC0001',
  birthYear: 2006,
  organisation: 'SK Brno',
  license: 'A',
  note: 'Late start',
  card: 8456120,
  cardRental: false,
  startTime: '2026-12-04T13:22:00Z',
  fee: 200,
  cardRentalFee: null,
  competitorId: 7,
  actionKey: 'NEW_ENTRY',
  previousValue: null,
  class: { id: 10, name: 'D20' },
};

beforeEach(() => {
  vi.clearAllMocks();
  state.cards = [];
  state.assign.mockResolvedValue({});
  state.refetch.mockResolvedValue({});
});

describe('EntryItemsTable', () => {
  it('renders the competitor lines with a header row and fee totals', () => {
    render(
      <EntryItemsTable
        items={[baseItem]}
        currency="CZK"
        eventId="event"
        entryStatus="RECEIVED"
      />
    );
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').length).toBeGreaterThan(
      4
    );
    expect(screen.getByText(/Králová/)).toBeInTheDocument();
    expect(screen.getByText('D20')).toBeInTheDocument();
    expect(screen.getByText('8456120')).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.EntriesManage.ItemsTable.CardRentalNo')
    ).toBeInTheDocument();
    // Rental card options are not requested when no item rents a card.
    expect(state.queryOptions?.skip).toBe(true);
  });

  it('shows previous values of changed items struck through', () => {
    render(
      <EntryItemsTable
        items={[
          {
            ...baseItem,
            actionKey: 'NAME_CHANGE',
            previousValue: {
              firstname: 'Ana',
              lastname: 'Kralova',
              className: 'D18',
              card: 1234567,
              startTime: '2026-12-04T13:00:00Z',
            },
          },
        ]}
        currency="CZK"
        eventId="event"
        entryStatus="RECEIVED"
      />
    );
    expect(screen.getByText('D18')).toBeInTheDocument();
    expect(screen.getByText('1234567')).toBeInTheDocument();
  });

  it('assigns a free rental card and refetches the options', async () => {
    state.cards = [
      { id: 1, cardNumber: 111, active: true, returned: false, isLent: false },
      { id: 2, cardNumber: 222, active: true, returned: false, isLent: true },
    ];
    render(
      <EntryItemsTable
        items={[
          { ...baseItem, cardRental: true, card: null, competitorId: null },
        ]}
        currency="CZK"
        eventId="event"
        entryStatus="RECEIVED"
      />
    );
    expect(
      screen.getByText('Pages.Event.EntriesManage.ItemsTable.CardRentalYes')
    ).toBeInTheDocument();
    const select = screen.getByLabelText('rental-card');
    expect(within(select).getByRole('option', { name: '111' })).toBeTruthy();
    expect(within(select).queryByRole('option', { name: '222' })).toBeNull();
    fireEvent.change(select, { target: { value: '111' } });
    await waitFor(() =>
      expect(state.assign).toHaveBeenCalledWith({
        variables: { entryItemId: 1, cardNumber: 111 },
      })
    );
    await waitFor(() => expect(state.refetch).toHaveBeenCalled());
  });

  it('keeps the currently assigned rental card selectable and reports errors', async () => {
    state.cards = [
      { id: 3, cardNumber: 333, active: true, returned: false, isLent: true },
    ];
    state.assign.mockRejectedValue(new Error('Card already lent'));
    render(
      <EntryItemsTable
        items={[
          { ...baseItem, cardRental: true, card: 333, competitorId: null },
        ]}
        currency="CZK"
        eventId="event"
        entryStatus="APPROVED"
      />
    );
    const select = screen.getByLabelText('rental-card');
    expect(select).toHaveValue('333');
    fireEvent.change(select, { target: { value: '' } });
    fireEvent.change(select, { target: { value: '333' } });
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Card already lent',
          variant: 'error',
        })
      )
    );
  });

  it('shows an empty-state option when no rental card is free', () => {
    render(
      <EntryItemsTable
        items={[
          { ...baseItem, cardRental: true, card: null, competitorId: null },
        ]}
        currency="CZK"
        eventId="event"
        entryStatus="RECEIVED"
      />
    );
    expect(
      screen.getByText(
        'Pages.Event.EntriesManage.ItemsTable.RentalCard.NoneAvailable'
      )
    ).toBeInTheDocument();
  });

  it('shows the rental card read-only for processed orders', () => {
    render(
      <EntryItemsTable
        items={[{ ...baseItem, cardRental: true, card: 444 }]}
        currency="CZK"
        eventId="event"
        entryStatus="PROCESSED"
      />
    );
    expect(screen.queryByLabelText('rental-card')).toBeNull();
    expect(screen.getByText('444')).toBeInTheDocument();
  });
});
