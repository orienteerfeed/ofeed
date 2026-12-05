import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Event } from '@/types';

type DocNode = { loc?: { source: { body: string } } };

const state = vi.hoisted(() => ({
  settings: undefined as undefined | Record<string, unknown>,
  settingsLoading: false,
  settingsError: undefined as undefined | Error,
  cards: [] as Array<Record<string, unknown>>,
  cardsLoading: false,
  refetch: vi.fn(),
  refetchCards: vi.fn(),
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  request: vi.fn(),
  toast: vi.fn(),
}));

// The component syncs local state from `data`, so its identity must be stable
// across renders like a real Apollo result.
let settingsCache: { source: unknown; data: unknown } | undefined;
function stableSettings() {
  if (!state.settings) return undefined;
  if (settingsCache?.source !== state.settings) {
    settingsCache = {
      source: state.settings,
      data: { eventServiceSettings: state.settings },
    };
  }
  return settingsCache.data;
}
let cardsCache: { source: unknown; data: unknown } | undefined;
function stableCards() {
  if (cardsCache?.source !== state.cards) {
    cardsCache = {
      source: state.cards,
      data: { eventRentalCards: state.cards },
    };
  }
  return cardsCache.data;
}

function lastButton(row: HTMLElement): HTMLButtonElement {
  const buttons = row.querySelectorAll('button');
  return buttons[buttons.length - 1] as HTMLButtonElement;
}

function mutation(name: string) {
  if (!state.mutations[name]) state.mutations[name] = vi.fn();
  return state.mutations[name]!;
}

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: DocNode) => {
    const body = doc.loc?.source.body ?? '';
    if (body.includes('query EventRentalCards')) {
      return {
        data: stableCards(),
        loading: state.cardsLoading,
        refetch: state.refetchCards,
      };
    }
    return {
      data: stableSettings(),
      loading: state.settingsLoading,
      error: state.settingsError,
      refetch: state.refetch,
    };
  },
  useMutation: (doc: DocNode) => {
    const body = doc.loc?.source.body ?? '';
    const name = /mutation (\w+)/.exec(body)?.[1] ?? 'unknown';
    return [mutation(name)];
  },
}));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({ request: state.request }),
}));
vi.mock('@/utils', () => ({ toast: state.toast }));
vi.mock('@/pages/Event/Settings/PromoCodeSettings', () => ({
  PromoCodeSettings: () => null,
}));
vi.mock('@/pages/Event/Settings/RegistrationFeeDiscountSettings', () => ({
  RegistrationFeeDiscountSettings: () => null,
}));
vi.mock('@/pages/Event/Settings/PaymentMethodsSettings', () => ({
  PaymentMethodsSettings: () => null,
}));
vi.mock('@/pages/Event/Settings/RentalCardDialog', () => ({
  RentalCardDialog: ({
    open,
    onCreated,
  }: {
    open: boolean;
    onCreated: () => Promise<void>;
  }) =>
    open ? <button onClick={() => void onCreated()}>created</button> : null,
}));
vi.mock('@/pages/Event/Settings/RentalCardImportDialog', () => ({
  RentalCardImportDialog: ({
    open,
    onImported,
  }: {
    open: boolean;
    onImported: () => Promise<void>;
  }) =>
    open ? <button onClick={() => void onImported()}>imported</button> : null,
}));
vi.mock('@/components/molecules', () => ({
  ConfirmDialog: ({
    open,
    confirmText,
    onConfirm,
  }: {
    open: boolean;
    confirmText: string;
    onConfirm: () => void;
    children?: ReactNode;
  }) => (open ? <button onClick={onConfirm}>{confirmText}</button> : null),
}));

import { ServicesSettingsTab } from '@/pages/Event/Settings/ServicesSettingsTab';

const t = ((key: string, def?: unknown) => {
  if (typeof def === 'string') return def;
  if (def && typeof def === 'object' && 'defaultValue' in def)
    return String((def as { defaultValue: string }).defaultValue);
  return key;
}) as unknown as TFunction;

const S = 'Pages.Event.Settings.Services.';

const event = {
  id: 'e1',
  name: 'Sprint',
  sportId: 3,
  date: '2026-12-04T09:00:00.000Z',
  timezone: 'Europe/Prague',
  organizer: 'OOB',
  location: 'Brno',
  published: true,
  entriesOpenAt: null,
  entriesCloseAt: null,
} as unknown as Event;

const systemService = {
  id: null,
  systemKey: 'CARD_RENTAL',
  active: false,
  name: 'Card rental',
  description: 'Rent SI cards',
  price: 50,
  maxQuantity: null,
  custom: false,
};
const comingSoon = {
  ...systemService,
  systemKey: 'CARD_CHANGE',
  name: 'Card change',
  description: 'Change SI card',
};
const customService = {
  id: 9,
  systemKey: null,
  active: true,
  name: 'Parking',
  description: 'Car park',
  price: 30,
  maxQuantity: 5,
  custom: true,
};

function renderTab(overrides: Partial<Event> = {}) {
  const onUpdated = vi.fn();
  render(
    <ServicesSettingsTab
      t={t}
      eventId="e1"
      event={{ ...event, ...overrides } as Event}
      onUpdated={onUpdated}
    />
  );
  return { onUpdated };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.mutations = {};
  state.settings = {
    eventId: 'e1',
    lateEntryFeePercent: 20,
    services: [systemService, comingSoon, customService],
  };
  state.settingsLoading = false;
  state.settingsError = undefined;
  state.cards = [];
  state.cardsLoading = false;
});

describe('ServicesSettingsTab states', () => {
  it('shows loading and error states', () => {
    state.settings = undefined;
    state.settingsLoading = true;
    const { unmount } = render(
      <ServicesSettingsTab t={t} eventId="e1" event={event} />
    );
    expect(
      screen.getByText('Pages.Event.Settings.Loading')
    ).toBeInTheDocument();
    unmount();

    state.settingsLoading = false;
    state.settingsError = new Error('boom');
    render(<ServicesSettingsTab t={t} eventId="e1" event={event} />);
    expect(screen.getByText(/Error: boom/)).toBeInTheDocument();
  });

  it('renders system and custom services', () => {
    renderTab();
    expect(screen.getByDisplayValue('20')).toBeInTheDocument();
    expect(screen.getByText('Rent SI cards')).toBeInTheDocument();
    expect(screen.getByText('Parking')).toBeInTheDocument();
    expect(screen.getByText('Car park')).toBeInTheDocument();
  });
});

describe('ServicesSettingsTab late entry fee', () => {
  const lateInput = () => screen.getByLabelText(`${S}LateEntry.Percent`);

  it('commits a valid percentage on blur', async () => {
    mutation('UpdateLateEntryFeePercent').mockResolvedValue({});
    renderTab();
    fireEvent.change(lateInput(), { target: { value: '25.5' } });
    fireEvent.blur(lateInput());
    await waitFor(() =>
      expect(mutation('UpdateLateEntryFeePercent')).toHaveBeenCalledWith({
        variables: { eventId: 'e1', lateEntryFeePercent: 25.5 },
      })
    );
  });

  it('rejects a negative percentage and restores the committed one', async () => {
    renderTab();
    fireEvent.change(lateInput(), { target: { value: '-3' } });
    fireEvent.blur(lateInput());
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' })
      )
    );
    expect(lateInput()).toHaveValue(20);
    expect(mutation('UpdateLateEntryFeePercent')).not.toHaveBeenCalled();
  });

  it('restores the value when the mutation fails', async () => {
    mutation('UpdateLateEntryFeePercent').mockRejectedValue(new Error('db'));
    renderTab();
    fireEvent.change(lateInput(), { target: { value: '30' } });
    fireEvent.blur(lateInput());
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'db' })
      )
    );
    expect(lateInput()).toHaveValue(20);
  });
});

describe('ServicesSettingsTab system services', () => {
  it('toggles a service and persists it', async () => {
    mutation('UpdateSystemEventService').mockResolvedValue({});
    renderTab();
    fireEvent.click(
      screen.getAllByRole('switch', { name: `${S}ActiveAria` })[0]!
    );
    await waitFor(() =>
      expect(mutation('UpdateSystemEventService')).toHaveBeenCalledWith({
        variables: {
          input: {
            eventId: 'e1',
            systemKey: 'CARD_RENTAL',
            active: true,
            price: 50,
          },
        },
      })
    );
  });

  it('keeps coming-soon services disabled', () => {
    renderTab();
    const switches = screen.getAllByRole('switch', { name: `${S}ActiveAria` });
    expect(switches.some(el => el.hasAttribute('disabled'))).toBe(true);
  });

  it('saves an edited price on blur and reverts on failure', async () => {
    mutation('UpdateSystemEventService').mockRejectedValue(new Error('nope'));
    renderTab();
    const prices = screen.getAllByLabelText(`${S}PriceAria`);
    fireEvent.change(prices[0]!, { target: { value: '75' } });
    fireEvent.blur(prices[0]!);

    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'nope' })
      )
    );
    await waitFor(() => expect(prices[0]).toHaveValue(50));
  });
});

describe('ServicesSettingsTab custom services', () => {
  const addButton = () => screen.getByRole('button', { name: `${S}Add` });

  it('creates a service from the draft', async () => {
    mutation('SaveCustomEventService').mockResolvedValue({});
    renderTab();
    fireEvent.change(screen.getByPlaceholderText(`${S}Placeholders.Name`), {
      target: { value: 'Bus' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(`${S}Placeholders.Description`),
      { target: { value: 'Shuttle' } }
    );
    fireEvent.change(screen.getByPlaceholderText(`${S}Placeholders.Price`), {
      target: { value: '12.5' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(`${S}Placeholders.MaxQuantity`),
      { target: { value: '40' } }
    );
    fireEvent.click(addButton());

    await waitFor(() => expect(state.refetch).toHaveBeenCalled());
    expect(mutation('SaveCustomEventService')).toHaveBeenCalledWith({
      variables: {
        input: {
          eventId: 'e1',
          id: null,
          active: true,
          name: 'Bus',
          description: 'Shuttle',
          price: 12.5,
          maxQuantity: 40,
        },
      },
    });
  });

  it('edits an existing service', async () => {
    mutation('SaveCustomEventService').mockResolvedValue({});
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: `${S}Edit` }));
    expect(screen.getByPlaceholderText(`${S}Placeholders.Name`)).toHaveValue(
      'Parking'
    );
    fireEvent.click(screen.getByRole('button', { name: `${S}Update` }));
    await waitFor(() =>
      expect(mutation('SaveCustomEventService')).toHaveBeenCalledWith(
        expect.objectContaining({
          variables: { input: expect.objectContaining({ id: 9 }) },
        })
      )
    );
  });

  it('shows save errors', async () => {
    mutation('SaveCustomEventService').mockRejectedValue(new Error('dup'));
    renderTab();
    fireEvent.click(addButton());
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'dup', variant: 'error' })
      )
    );
  });

  it('deletes a service and reports failures', async () => {
    mutation('DeleteCustomEventService').mockResolvedValueOnce({});
    mutation('DeleteCustomEventService').mockRejectedValueOnce(
      new Error('in use')
    );
    renderTab();
    const deleteButton = () =>
      screen
        .getAllByRole('button')
        .filter(b => b.querySelector('svg.lucide-trash-2'))
        .find(b => b.closest('tr')?.textContent?.includes('Parking'))!;

    fireEvent.click(deleteButton());
    await waitFor(() =>
      expect(mutation('DeleteCustomEventService')).toHaveBeenCalledWith({
        variables: { eventId: 'e1', id: 9 },
      })
    );
    await waitFor(() => expect(state.refetch).toHaveBeenCalled());

    fireEvent.click(deleteButton());
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'in use' })
      )
    );
  });

  it('shows an empty state without custom services', () => {
    state.settings = { eventId: 'e1', lateEntryFeePercent: null, services: [] };
    renderTab();
    expect(screen.getByText(`${S}EmptyCustom`)).toBeInTheDocument();
  });
});

describe('ServicesSettingsTab entries window', () => {
  const openAt = () => screen.getByLabelText('Entries open at');
  const closeAt = () => screen.getByLabelText('Entries close at');

  it('saves the window on blur', async () => {
    state.request.mockResolvedValue(undefined);
    const { onUpdated } = renderTab();
    fireEvent.change(openAt(), { target: { value: '2026-12-01T08:00' } });
    fireEvent.blur(openAt());

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    const [, options] = state.request.mock.calls[0] as [
      string,
      { method: string; body: string },
    ];
    expect(options.method).toBe('PUT');
    const body = JSON.parse(options.body) as Record<string, unknown>;
    expect(body.entriesOpenAt).toBe(new Date('2026-12-01T08:00').toISOString());
    expect(body.entriesCloseAt).toBeNull();
    expect(body.splitPublicationMode).toBe('UNRESTRICTED');
  });

  it('does not save when nothing changed', () => {
    renderTab();
    fireEvent.blur(openAt());
    expect(state.request).not.toHaveBeenCalled();
  });

  it('rejects a close time before the open time', () => {
    renderTab();
    fireEvent.change(openAt(), { target: { value: '2026-12-05T08:00' } });
    fireEvent.change(closeAt(), { target: { value: '2026-12-01T08:00' } });
    expect(
      screen.getAllByText('Entries close must be after entries open.').length
    ).toBeGreaterThan(0);
    fireEvent.blur(closeAt());
    expect(state.request).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
  });

  it('refuses to save for incomplete events', () => {
    renderTab({ location: '' } as Partial<Event>);
    fireEvent.change(openAt(), { target: { value: '2026-12-01T08:00' } });
    fireEvent.blur(openAt());
    expect(state.request).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Something went wrong' })
    );
  });

  it('forwards request callbacks to toasts', async () => {
    state.request.mockImplementation(
      async (
        _u: string,
        o: { onSuccess: () => void; onError: (e: unknown) => void }
      ) => {
        o.onError({ message: 'bad' });
        o.onSuccess();
      }
    );
    renderTab();
    fireEvent.change(closeAt(), { target: { value: '2026-12-09T08:00' } });
    fireEvent.blur(closeAt());
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'bad' })
      )
    );
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
  });
});

describe('ServicesSettingsTab rental cards', () => {
  const cards = [
    {
      id: 1,
      cardNumber: 8123456,
      active: true,
      returned: false,
      isLent: false,
    },
    { id: 2, cardNumber: 8999999, active: true, returned: false, isLent: true },
  ];
  const C = `${S}RentalCards.`;

  it('shows loading, empty and no-result states', () => {
    state.cardsLoading = true;
    const { unmount } = render(
      <ServicesSettingsTab t={t} eventId="e1" event={event} />
    );
    expect(screen.getAllByText('Pages.Event.Settings.Loading')).toHaveLength(1);
    unmount();

    state.cardsLoading = false;
    const second = render(
      <ServicesSettingsTab t={t} eventId="e1" event={event} />
    );
    expect(screen.getByText(`${C}Empty`)).toBeInTheDocument();
    second.unmount();

    state.cards = cards;
    render(<ServicesSettingsTab t={t} eventId="e1" event={event} />);
    fireEvent.change(screen.getByPlaceholderText(`${C}SearchPlaceholder`), {
      target: { value: '777' },
    });
    expect(screen.getByText(`${C}NoResults`)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(`${C}SearchPlaceholder`), {
      target: { value: '8123' },
    });
    expect(screen.getByText('8123456')).toBeInTheDocument();
    expect(screen.queryByText('8999999')).not.toBeInTheDocument();
  });

  it('toggles flags and refetches, reporting errors', async () => {
    state.cards = cards;
    mutation('UpdateEventRentalCard').mockResolvedValueOnce({});
    mutation('UpdateEventRentalCard').mockRejectedValueOnce(new Error('x'));
    renderTab();
    const returned = screen.getAllByRole('switch', {
      name: `${C}Columns.Returned`,
    });
    fireEvent.click(returned[0]!);
    await waitFor(() =>
      expect(mutation('UpdateEventRentalCard')).toHaveBeenCalledWith({
        variables: { input: { eventId: 'e1', id: 1, returned: true } },
      })
    );
    await waitFor(() => expect(state.refetchCards).toHaveBeenCalled());

    fireEvent.click(
      screen.getAllByRole('switch', { name: `${C}Columns.Active` })[0]!
    );
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'x' })
      )
    );
  });

  it('deletes a card, but not a lent one', async () => {
    state.cards = cards;
    mutation('DeleteEventRentalCard').mockResolvedValue({});
    renderTab();
    const row = (n: string) => screen.getByText(n).closest('tr')!;
    const trash = (n: string) => lastButton(row(n));

    expect(trash('8999999')).toBeDisabled();
    fireEvent.click(trash('8123456'));
    await waitFor(() =>
      expect(mutation('DeleteEventRentalCard')).toHaveBeenCalledWith({
        variables: { eventId: 'e1', id: 1 },
      })
    );
  });

  it('reports failing single deletes', async () => {
    state.cards = cards;
    mutation('DeleteEventRentalCard').mockRejectedValue(new Error('locked'));
    renderTab();
    fireEvent.click(lastButton(screen.getByText('8123456').closest('tr')!));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'locked' })
      )
    );
  });

  it('deletes all cards after confirmation', async () => {
    state.cards = cards;
    mutation('DeleteAllEventRentalCards').mockResolvedValue({});
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: `${C}DeleteAll` }));
    fireEvent.click(
      screen.getByRole('button', { name: `${C}DeleteAllConfirm.Confirm` })
    );
    await waitFor(() =>
      expect(mutation('DeleteAllEventRentalCards')).toHaveBeenCalledWith({
        variables: { eventId: 'e1' },
      })
    );
    await waitFor(() => expect(state.refetchCards).toHaveBeenCalled());
  });

  it('reports failing delete-all', async () => {
    state.cards = cards;
    mutation('DeleteAllEventRentalCards').mockRejectedValue(new Error('all'));
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: `${C}DeleteAll` }));
    fireEvent.click(
      screen.getByRole('button', { name: `${C}DeleteAllConfirm.Confirm` })
    );
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'all' })
      )
    );
  });

  it('refetches after a card is created or imported', async () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: `${C}Add` }));
    fireEvent.click(screen.getByText('created'));
    await waitFor(() => expect(state.refetchCards).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: `${C}Import` }));
    fireEvent.click(screen.getByText('imported'));
    await waitFor(() => expect(state.refetchCards).toHaveBeenCalledTimes(2));
  });
});
