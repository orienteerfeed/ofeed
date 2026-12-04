import type { EntryOrder, PaymentMethodType } from '@repo/shared';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCartStore, type CartEntryItem } from '@/stores/cart';

const mocks = vi.hoisted(() => ({
  createOrder: vi.fn(),
  paymentMethods: vi.fn(),
  toast: vi.fn(),
  promoChange: null as
    | null
    | ((selection: {
        code: string;
        fingerprint: string;
        ready: boolean;
      }) => void),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: (await import('../Admin/admin-test-support')).LinkStub,
}));
vi.mock(
  '@/components/ui/select',
  async () => (await import('../Admin/admin-test-support')).selectModule
);
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { email: 'jan@example.test', firstname: 'Jan', lastname: 'Novak' },
  }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
// BillingDetailsFields loads the country list through the BillingCountries
// query. The result must be referentially stable, as an Apollo cache result is.
vi.mock('@apollo/client/react', () => {
  const result = {
    data: { countries: [{ countryCode: 'CZ', countryName: 'Czechia' }] },
    error: undefined,
  };
  return { useQuery: () => result };
});

vi.mock('@/pages/Checkout/QrPaymentInstructions', () => ({
  QrPaymentInstructions: () => <p>QR payment request</p>,
}));
vi.mock('@/pages/Checkout/CheckoutPromoCode', () => ({
  CheckoutPromoCode: ({
    eventId,
    onChange,
  }: {
    eventId: string;
    onChange: (
      eventId: string,
      value: { code: string; fingerprint: string; ready: boolean },
      quoteUpdate?: boolean
    ) => void;
  }) => {
    mocks.promoChange = value => onChange(eventId, value);
    return <span>promo for {eventId}</span>;
  },
}));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useCreateEntryOrder: () => ({ mutateAsync: mocks.createOrder }),
  useEventEntryPaymentMethods: mocks.paymentMethods,
}));

import { CheckoutPage } from '@/pages/Checkout/CheckoutPage';

const item = (overrides: Partial<CartEntryItem> = {}) => ({
  eventId: 'event-1',
  eventName: 'Sprint Cup',
  currencyCode: 'CZK',
  classId: 10,
  className: 'H21',
  firstname: 'Jan',
  lastname: 'Novak',
  registration: 'ZBM8001',
  birthYear: 1990,
  organisation: 'SK Brno',
  license: 'A',
  note: 'Late start',
  card: 123456,
  cardRental: true,
  startTime: '2026-12-04T09:00:00.000Z',
  fee: 200,
  cardRentalFee: 50,
  ...overrides,
});

function order(
  paymentMethod: PaymentMethodType,
  totalAmount: number,
  eventId = 'event-1'
): EntryOrder {
  return {
    id: `order-${eventId}`,
    eventId,
    status: 'RECEIVED',
    paid: totalAmount === 0,
    paymentMethod,
    paymentReference: '2674805125',
    userId: null,
    contactEmail: 'jan@example.test',
    contactFirstname: 'Jan',
    contactLastname: 'Novak',
    totalAmount,
    currency: 'CZK',
    createdAt: new Date(),
    items: [],
    detailAccessToken: 'token',
    paymentUrl: 'https://pay.example.test',
    qrPayment: {
      payload: 'SPD*1.0',
      bankAccountIban: 'CZ6508000000192000145399',
      bankAccountName: null,
      amount: totalAmount,
      currency: 'CZK',
      paymentReference: '2674805125',
      constantSymbol: '0308',
      recipientMessage: 'Entry',
    },
  };
}

beforeEach(() => {
  useCartStore.getState().clear();
  mocks.paymentMethods.mockImplementation((eventId: string) => ({
    data:
      eventId === 'event-2'
        ? [{ type: 'CUSTOM_PAYMENT_LINK', displayName: 'Club pay' }]
        : [
            { type: 'CASH', displayName: null },
            { type: 'QR_PAYMENT', displayName: null },
          ],
    isLoading: false,
    isError: false,
  }));
});
afterEach(() => {
  vi.clearAllMocks();
  useCartStore.getState().clear();
});

const submit = () =>
  fireEvent.click(
    screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
  );

describe('CheckoutPage', () => {
  it('shows an empty cart', () => {
    render(<CheckoutPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Pages.Checkout.Title' })
    ).toBeInTheDocument();
    expect(screen.getByText('Pages.Checkout.EmptyCart')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Pages.Checkout.BackHome' })
    ).toBeInTheDocument();
  });

  it('groups cart items by event and submits one order per event', async () => {
    useCartStore.getState().addItem(item());
    useCartStore.getState().addItem(
      item({
        eventId: 'event-2',
        eventName: 'Night O',
        cardRental: false,
        cardRentalFee: null,
        fee: 0,
      })
    );
    mocks.createOrder
      .mockResolvedValueOnce(order('QR_PAYMENT', 250))
      .mockResolvedValueOnce(order('CUSTOM_PAYMENT_LINK', 100, 'event-2'));
    render(<CheckoutPage />);

    expect(screen.getByRole('link', { name: 'Sprint Cup' })).toHaveAttribute(
      'href',
      '/events/event-1'
    );
    expect(screen.getByText('Night O')).toBeInTheDocument();
    expect(
      screen.getByText('H21 · ZBM8001 · Pages.Checkout.CardRental')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Club pay' })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole('option', {
        name: 'Pages.Checkout.PaymentMethods.Methods.QR_PAYMENT',
      })[0]!
    );

    fireEvent.click(screen.getByLabelText('Billing.UsePayer'));
    fireEvent.click(screen.getByLabelText('Billing.UsePayer'));

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
      ).toBeEnabled()
    );
    submit();

    await waitFor(() => expect(mocks.createOrder).toHaveBeenCalledTimes(2));
    expect(mocks.createOrder).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        eventId: 'event-1',
        paymentLinkLanguage: 'en',
        order: expect.objectContaining({
          contactEmail: 'jan@example.test',
          paymentMethod: 'QR_PAYMENT',
          payerDetails: null,
          items: [
            expect.objectContaining({
              classId: 10,
              registration: 'ZBM8001',
              note: 'Late start',
              startTime: '2026-12-04T09:00:00.000Z',
            }),
          ],
        }),
      })
    );
    expect(mocks.createOrder).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventId: 'event-2',
        order: expect.objectContaining({
          paymentMethod: 'CUSTOM_PAYMENT_LINK',
        }),
      })
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Pages.Checkout.SuccessTitle',
      })
    ).toBeInTheDocument();
    expect(screen.getAllByText('QR payment request')).toHaveLength(2);
    expect(
      screen.getByRole('link', {
        name: 'Pages.Checkout.CustomPayment.OpenPaymentLink',
      })
    ).toHaveAttribute('href', 'https://pay.example.test');
    expect(screen.getByText('Pages.Checkout.SuccessDescription')).toBeVisible();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'success' })
    );
  });

  it('keeps remaining items and completed orders after a partial failure', async () => {
    useCartStore.getState().addItem(item());
    useCartStore
      .getState()
      .addItem(item({ eventId: 'event-2', eventName: 'Night O' }));
    mocks.createOrder
      .mockResolvedValueOnce(order('CASH', 250))
      .mockRejectedValueOnce(new Error('PROMO_EXPIRED'));
    render(<CheckoutPage />);

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
      ).toBeEnabled()
    );
    submit();

    expect(
      await screen.findByText('Pages.Checkout.PartialSuccessTitle')
    ).toBeInTheDocument();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Pages.Checkout.OrderErrorToast',
        description: 'PromoCodes.Invalid',
      })
    );
    expect(
      screen.getByText('Pages.Checkout.CashPayment.Title')
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Pages.Checkout.CashPayment.QrCodeAriaLabel')
    ).toBeInTheDocument();
    expect(screen.getByText('Night O')).toBeInTheDocument();
  });

  it('shows a free order confirmation', async () => {
    useCartStore.getState().addItem(item({ fee: 0, cardRentalFee: null }));
    mocks.createOrder.mockResolvedValueOnce(order('CASH', 0));
    render(<CheckoutPage />);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
      ).toBeEnabled()
    );
    submit();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Pages.Checkout.SuccessTitle',
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByText('Pages.Checkout.NoPaymentRequired')
    ).toHaveLength(2);
  });

  it('reports invalid payer details and generic errors', async () => {
    useCartStore.getState().addItem(item());
    mocks.createOrder.mockRejectedValueOnce(new Error('Server down'));
    render(<CheckoutPage />);

    fireEvent.click(screen.getByLabelText('Billing.UsePayer'));
    // Blank values pass the native required check but fail the shared schema.
    for (const key of ['Name', 'Street', 'City', 'PostalCode']) {
      fireEvent.change(screen.getByLabelText(`Billing.${key}`), {
        target: { value: ' ' },
      });
    }
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
      ).toBeEnabled()
    );
    submit();
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Billing.Invalid' })
      )
    );
    expect(mocks.createOrder).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Billing.UsePayer'));
    submit();
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Server down' })
      )
    );
  });

  it('blocks submission while a promo code quote is pending and removes items', async () => {
    useCartStore.getState().addItem(item());
    render(<CheckoutPage />);
    act(() =>
      mocks.promoChange?.({ code: 'SAVE10', fingerprint: 'x', ready: false })
    );
    expect(
      screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
    ).toBeDisabled();
    expect(screen.queryByText('Pages.Checkout.Total')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Checkout.RemoveItem' })
    );
    expect(screen.getByText('Pages.Checkout.EmptyCart')).toBeInTheDocument();
  });

  it('validates contact fields on blur', async () => {
    useCartStore.getState().addItem(item());
    const { container } = render(<CheckoutPage />);
    // The contact labels are not linked to their inputs (Field gets no id),
    // so the inputs are located by name.
    const input = (name: string) =>
      container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    const email = input('email');
    fireEvent.change(email, { target: { value: '' } });
    fireEvent.blur(email);
    expect(
      await screen.findByText('Pages.Checkout.Form.Errors.EmailRequired')
    ).toBeInTheDocument();
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    fireEvent.blur(email);
    expect(
      await screen.findByText('Pages.Checkout.Form.Errors.EmailInvalid')
    ).toBeInTheDocument();
    const firstname = input('firstname');
    fireEvent.change(firstname, { target: { value: ' ' } });
    fireEvent.blur(firstname);
    expect(
      await screen.findByText('Pages.Checkout.Form.Errors.FirstnameRequired')
    ).toBeInTheDocument();
  });

  it.each([
    [{ isLoading: true, isError: false, data: undefined }, 'Loading'],
    [{ isLoading: false, isError: true, data: undefined }, 'LoadError'],
    [{ isLoading: false, isError: false, data: [] }, 'NoneAvailable'],
  ])('shows payment method state %#', (state, key) => {
    mocks.paymentMethods.mockReturnValue(state);
    useCartStore.getState().addItem(item());
    render(<CheckoutPage />);
    expect(
      screen.getByText(`Pages.Checkout.PaymentMethods.${key}`)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Pages.Checkout.SubmitOrder' })
    ).toBeDisabled();
  });
});
