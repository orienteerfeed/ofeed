import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  entry: undefined as undefined | Record<string, unknown>,
  loading: false,
  entryError: undefined as undefined | Error,
  availability: undefined as undefined | Record<string, unknown>,
  availabilityLoading: false,
  availabilityError: undefined as undefined | Error,
  paymentMethods: undefined as undefined | Array<Record<string, unknown>>,
  update: vi.fn(),
  navigate: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({
    data: state.entry ? { entryOrderById: state.entry } : undefined,
    loading: state.loading,
    error: state.entryError,
  }),
  useMutation: () => [state.update, { loading: false }],
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => state.navigate,
  useParams: () => ({ eventId: 'event', entryId: 'entry' }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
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
  BackLink: () => <a href="#back">back</a>,
  ButtonWithSpinner: ({
    children,
    isSubmitting,
    ...rest
  }: {
    children: ReactNode;
    isSubmitting?: boolean;
    type?: 'submit' | 'button';
  }) => (
    <button {...rest} data-submitting={isSubmitting ? 'true' : undefined}>
      {children}
    </button>
  ),
}));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useEventEntryAvailability: () => ({
    data: state.availability,
    isLoading: state.availabilityLoading,
    error: state.availabilityError,
  }),
  useEventEntryPaymentMethods: () => ({ data: state.paymentMethods }),
}));
vi.mock('@/utils', () => ({ toast: state.toast }));

import { EventEntryOrderEditPage } from '@/pages/Event/Entries/EventEntryOrderEditPage';

function makeEntry() {
  return {
    id: 'entry',
    contactEmail: 'anna@test.invalid',
    contactFirstname: 'Anna',
    contactLastname: 'Králová',
    paymentMethod: 'QR_PAYMENT',
    items: [
      {
        id: 7,
        classId: 1,
        firstname: 'Jan',
        lastname: 'Novák',
        registration: 'ABC9001',
        birthYear: null,
        organisation: 'Club',
        license: null,
        note: null,
        card: 123456,
        cardRental: false,
        startTime: null,
      },
    ],
  };
}

function makeAvailability(overrides: Record<string, unknown> = {}) {
  return {
    currency: { code: 'CZK' },
    registrationFeeDiscounts: [],
    entryActions: [{ key: 'CARD_RENTAL', enabled: true, price: 50 }],
    classes: [
      {
        id: 1,
        name: 'H21',
        isFull: false,
        startMode: 'FreeStart',
        birthYearFrom: null,
        birthYearTo: null,
        slots: [],
      },
      {
        id: 2,
        name: 'D21',
        isFull: true,
        startMode: 'FreeStart',
        birthYearFrom: null,
        birthYearTo: null,
        slots: [],
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.entry = makeEntry();
  state.loading = false;
  state.entryError = undefined;
  state.availability = makeAvailability();
  state.availabilityLoading = false;
  state.availabilityError = undefined;
  state.paymentMethods = [{ type: 'QR_PAYMENT', displayName: null }];
  state.update.mockResolvedValue({});
  state.navigate.mockResolvedValue(undefined);
});

const save = () => screen.getByRole('button', { name: 'Operations.Save' });

describe('EventEntryOrderEditPage states', () => {
  it('shows a spinner while loading', () => {
    state.loading = true;
    render(<EventEntryOrderEditPage />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByText('back')).not.toBeInTheDocument();
  });

  it('shows an alert on load errors', () => {
    state.entryError = new Error('x');
    render(<EventEntryOrderEditPage />);
    expect(screen.getByText('ErrorMessage')).toBeInTheDocument();
  });

  it('shows not found when the entry is missing', () => {
    state.entry = undefined;
    render(<EventEntryOrderEditPage />);
    expect(
      screen.getByText('Pages.Event.EntriesManage.Detail.NotFound')
    ).toBeInTheDocument();
  });
});

describe('EventEntryOrderEditPage form', () => {
  it('prefills contact and item values', async () => {
    render(<EventEntryOrderEditPage />);

    expect(
      await screen.findByDisplayValue('anna@test.invalid')
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue('Jan')).toBeInTheDocument();
    expect(screen.getByDisplayValue('ABC9001')).toBeInTheDocument();
    expect(screen.getByDisplayValue('123456')).toBeInTheDocument();
  });

  it('saves the trimmed payload and navigates to the detail', async () => {
    render(<EventEntryOrderEditPage />);
    const firstname = await screen.findByDisplayValue('Jan');
    fireEvent.change(firstname, { target: { value: '  Petr ' } });
    fireEvent.change(screen.getByDisplayValue('Club'), {
      target: { value: '' },
    });
    fireEvent.click(save());

    await waitFor(() => expect(state.update).toHaveBeenCalledTimes(1));
    const { variables } = state.update.mock.calls[0]?.[0] as {
      variables: {
        entryId: string;
        input: {
          paymentMethod: string;
          items: Array<Record<string, unknown>>;
        };
      };
    };
    expect(variables.entryId).toBe('entry');
    expect(variables.input.paymentMethod).toBe('QR_PAYMENT');
    expect(variables.input.items[0]).toMatchObject({
      entryItemId: 7,
      classId: 1,
      firstname: 'Petr',
      organisation: undefined,
      card: 123456,
    });
    await waitFor(() =>
      expect(state.navigate).toHaveBeenCalledWith({
        to: '/events/$eventId/entries/$entryId',
        params: { eventId: 'event', entryId: 'entry' },
      })
    );
  });

  it('shows contact validation errors and blocks saving', async () => {
    render(<EventEntryOrderEditPage />);
    const email = await screen.findByDisplayValue('anna@test.invalid');
    fireEvent.change(email, { target: { value: 'nope' } });
    expect(
      screen.getByText('Pages.Checkout.Form.Errors.EmailInvalid')
    ).toBeInTheDocument();
    fireEvent.change(email, { target: { value: '' } });
    expect(
      screen.getByText('Pages.Checkout.Form.Errors.EmailRequired')
    ).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue('Anna'), {
      target: { value: '' },
    });
    fireEvent.change(screen.getByDisplayValue('Králová'), {
      target: { value: '' },
    });
    expect(
      screen.getByText('Pages.Checkout.Form.Errors.FirstnameRequired')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Checkout.Form.Errors.LastnameRequired')
    ).toBeInTheDocument();

    fireEvent.click(save());
    expect(state.update).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
  });

  it('shows item validation errors', async () => {
    render(<EventEntryOrderEditPage />);
    fireEvent.change(await screen.findByDisplayValue('Jan'), {
      target: { value: '' },
    });
    expect(
      screen.getByText('Pages.Event.Entries.Form.Errors.FirstnameRequired')
    ).toBeInTheDocument();
    fireEvent.click(save());
    expect(state.update).not.toHaveBeenCalled();
  });

  it('reports a failing mutation', async () => {
    state.update.mockRejectedValue(new Error('conflict'));
    render(<EventEntryOrderEditPage />);
    await screen.findByDisplayValue('Jan');
    fireEvent.click(save());

    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'conflict', variant: 'error' })
      )
    );
    expect(state.navigate).not.toHaveBeenCalled();
  });

  it('adds and removes items, and disables removing the last one', async () => {
    render(<EventEntryOrderEditPage />);
    await screen.findByDisplayValue('Jan');
    const removeButtons = () =>
      screen
        .getAllByText('Pages.Checkout.RemoveItem')
        .map(el => el.closest('button')!);
    expect(removeButtons()[0]).toBeDisabled();

    fireEvent.click(screen.getByText('Pages.Event.Entries.Form.AddToCart'));
    expect(removeButtons()).toHaveLength(2);
    fireEvent.click(removeButtons()[1]!);
    expect(removeButtons()).toHaveLength(1);
  });

  it('toggles card rental, clearing the SI card', async () => {
    render(<EventEntryOrderEditPage />);
    const card = await screen.findByDisplayValue('123456');
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(card).toBeDisabled());
    expect(card).toHaveValue('');
  });

  it('fills missing payment method from the first available one', async () => {
    state.entry = { ...makeEntry(), paymentMethod: null };
    render(<EventEntryOrderEditPage />);
    await screen.findByDisplayValue('Jan');
    fireEvent.click(save());
    await waitFor(() => expect(state.update).toHaveBeenCalled());
    const { variables } = state.update.mock.calls[0]?.[0] as {
      variables: { input: { paymentMethod: string } };
    };
    expect(variables.input.paymentMethod).toBe('QR_PAYMENT');
  });

  it('warns when no payment methods exist', async () => {
    state.entry = { ...makeEntry(), paymentMethod: null };
    state.paymentMethods = [];
    render(<EventEntryOrderEditPage />);
    await screen.findByDisplayValue('Jan');
    expect(
      screen.getByText('Pages.Checkout.PaymentMethods.NoneAvailable')
    ).toBeInTheDocument();
    fireEvent.click(save());
    expect(state.update).not.toHaveBeenCalled();
  });

  it('renders a start time select for start-list classes', async () => {
    state.availability = makeAvailability({
      classes: [
        {
          id: 1,
          name: 'H21',
          isFull: false,
          startMode: 'StartList',
          birthYearFrom: null,
          birthYearTo: null,
          slots: [{ id: 1, startTime: '2026-12-05T09:00:00.000Z' }],
        },
      ],
    });
    render(<EventEntryOrderEditPage />);
    await screen.findByDisplayValue('Jan');
    expect(
      screen.getByText('Pages.Event.Entries.Form.StartTimePlaceholder')
    ).toBeInTheDocument();
    fireEvent.click(save());
    expect(state.update).not.toHaveBeenCalled();
    expect(
      screen.getByText('Pages.Event.Entries.Form.Errors.StartTimeRequired')
    ).toBeInTheDocument();
  });

  it('cancels back to the detail page', async () => {
    render(<EventEntryOrderEditPage />);
    await screen.findByDisplayValue('Jan');
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Cancel' }));
    expect(state.navigate).toHaveBeenCalledWith({
      to: '/events/$eventId/entries/$entryId',
      params: { eventId: 'event', entryId: 'entry' },
    });
  });
});
