import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  payments: [] as Array<Record<string, unknown>>,
  isLoading: false,
  mutateAsync: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/utils', () => ({ toast: state.toast }));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useEntryPayments: () => ({
    data: state.payments,
    isLoading: state.isLoading,
  }),
  useRecordEntryPayment: () => ({
    mutateAsync: state.mutateAsync,
    isPending: false,
  }),
}));

import { EntryPaymentLedger } from '@/pages/Event/Entries/EntryPaymentLedger';

const L = 'Pages.Event.EntriesManage.PaymentLedger.';
const DEVICE_KEY = 'orienteerfeed:entry-payments:device-id';

function renderLedger(canRecord = true, totalAmount = 300) {
  const onRecorded = vi.fn().mockResolvedValue(undefined);
  render(
    <EntryPaymentLedger
      eventId="e1"
      entryId="o1"
      totalAmount={totalAmount}
      currency="CZK"
      canRecord={canRecord}
      onRecorded={onRecorded}
    />
  );
  return { onRecorded };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  state.payments = [];
  state.isLoading = false;
  state.mutateAsync.mockResolvedValue({});
});

describe('EntryPaymentLedger', () => {
  it('shows loading and empty states', () => {
    state.isLoading = true;
    const { unmount } = render(
      <EntryPaymentLedger
        eventId="e"
        entryId="o"
        totalAmount={0}
        currency="CZK"
        canRecord={false}
        onRecorded={vi.fn()}
      />
    );
    expect(screen.getByText('Loading')).toBeInTheDocument();
    unmount();

    state.isLoading = false;
    renderLedger(false);
    expect(screen.getByText(`${L}Empty`)).toBeInTheDocument();
    expect(screen.getByText(`${L}Unpaid`)).toBeInTheDocument();
    expect(screen.queryByText(`${L}Record`)).not.toBeInTheDocument();
  });

  it.each([
    [100, 'Partial'],
    [300, 'Paid'],
    [400, 'Overpaid'],
  ])('derives the state for %s received', (amount, label) => {
    state.payments = [
      {
        id: 'p1',
        method: 'CASH',
        amount,
        currency: 'CZK',
        paidAt: '2026-12-01T10:00:00Z',
        bookingDate: null,
        deviceId: 'dev-1',
      },
    ];
    renderLedger();
    expect(screen.getByText(`${L}${label}`)).toBeInTheDocument();
    expect(screen.getByText(`${L}Methods.CASH`)).toBeInTheDocument();
  });

  it('lists QR payments using the booking date', () => {
    state.payments = [
      {
        id: 'p2',
        method: 'QR',
        amount: 50,
        currency: 'CZK',
        paidAt: '2026-12-01T10:00:00Z',
        bookingDate: '2026-12-02',
        deviceId: 'bank',
      },
    ];
    renderLedger();
    expect(screen.getByText(`${L}Methods.QR`)).toBeInTheDocument();
    expect(screen.getByText(/bank/)).toBeInTheDocument();
  });

  it('records a cash payment prefilled with the open balance', async () => {
    const { onRecorded } = renderLedger();
    fireEvent.click(screen.getByText(`${L}Record`));

    expect(screen.getByLabelText(`${L}Amount`)).toHaveValue(300);
    fireEvent.change(screen.getByLabelText(`${L}Device`), {
      target: { value: ' till-1 ' },
    });
    fireEvent.click(screen.getByText(`${L}Confirm`));

    await waitFor(() => expect(onRecorded).toHaveBeenCalledTimes(1));
    const call = state.mutateAsync.mock.calls[0]?.[0] as {
      payment: Record<string, unknown>;
    };
    expect(call.payment).toMatchObject({
      method: 'CASH',
      amount: 300,
      currency: 'CZK',
      deviceId: 'till-1',
    });
    expect(window.localStorage.getItem(DEVICE_KEY)).toBe('till-1');
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'success' })
    );
  });

  it('does not submit an invalid amount or empty device', () => {
    renderLedger();
    fireEvent.click(screen.getByText(`${L}Record`));
    fireEvent.change(screen.getByLabelText(`${L}Amount`), {
      target: { value: '0' },
    });
    fireEvent.change(screen.getByLabelText(`${L}Device`), {
      target: { value: 'd' },
    });
    fireEvent.submit(screen.getByLabelText(`${L}Amount`).closest('form')!);
    expect(state.mutateAsync).not.toHaveBeenCalled();
  });

  it('reuses the stored device id and surfaces mutation errors', async () => {
    window.localStorage.setItem(DEVICE_KEY, 'stored-dev');
    state.mutateAsync.mockRejectedValue(new Error('conflict'));
    const { onRecorded } = renderLedger();
    fireEvent.click(screen.getByText(`${L}Record`));
    fireEvent.change(screen.getByLabelText(`${L}Method`), {
      target: { value: 'QR' },
    });
    expect(screen.getByLabelText(`${L}Device`)).toHaveValue('stored-dev');
    fireEvent.click(screen.getByText(`${L}Confirm`));

    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'conflict', variant: 'error' })
      )
    );
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
