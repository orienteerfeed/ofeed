import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ENDPOINTS } from '@/lib/api/endpoints';
import type { EventFormData } from '@/types';

type DocNode = { loc?: { source: { body: string } } };
type RequestOptions = {
  method?: string;
  body?: unknown;
  onSuccess?: (response: unknown) => void;
  onError?: (error: unknown) => void;
};

const mocks = vi.hoisted(() => {
  const sports = {
    data: { sports: [{ id: 3, name: 'Foot-O' }] },
    loading: false,
    error: undefined as Error | undefined,
  };
  const countries = {
    data: { countries: [{ countryCode: 'CZ', countryName: 'Czechia' }] },
    loading: false,
    error: undefined as Error | undefined,
  };
  const currencies = {
    data: { currencies: [{ iso4217Alpha3: 'CZK' }] },
    loading: false,
  };
  return {
    sports,
    countries,
    currencies,
    post: vi.fn(),
    request: vi.fn(),
    navigate: vi.fn(),
    toast: vi.fn(),
    identify: vi.fn(() => 'Event:e1'),
    modify: vi.fn(),
  };
});

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: DocNode) => {
    const body = doc.loc?.source.body ?? '';
    if (body.includes('SportsQuery')) return mocks.sports;
    if (body.includes('CountriesQuery')) return mocks.countries;
    return mocks.currencies;
  },
  useApolloClient: () => ({
    cache: { identify: mocks.identify, modify: mocks.modify },
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('@/hooks', () => ({ useApi: () => ({ post: mocks.post }) }));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({ request: mocks.request }),
}));
vi.mock('@/utils/toast', () => ({ toast: mocks.toast }));
vi.mock('@/components/atoms', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    Select: (props: {
      value?: string;
      placeholder?: string;
      disabled?: boolean;
      onValueChange?: (v: string) => void;
      options?: { value: string; label: ReactNode }[];
    }) => (
      <select
        aria-label={props.placeholder || 'select'}
        value={props.value ?? ''}
        disabled={props.disabled}
        onChange={e => props.onValueChange?.(e.target.value)}
      >
        <option value="" />
        {(props.options ?? []).slice(0, 50).map(o => (
          <option key={o.value} value={o.value}>
            {o.value}
          </option>
        ))}
      </select>
    ),
  };
});

import { EventForm } from '@/pages/Event/Settings/EventForm';

const t = ((key: string, def?: unknown) => {
  if (typeof def === 'string') return def;
  if (def && typeof def === 'object' && 'defaultValue' in def)
    return String((def as { defaultValue: string }).defaultValue);
  return key;
}) as unknown as TFunction;

const P = 'Pages.Event.Form.';

function renderForm(
  props: Partial<Parameters<typeof EventForm>[0]> = {}
): ReturnType<typeof render> {
  return render(<EventForm t={t} {...props} />);
}

const ph = (key: string) =>
  screen.getByPlaceholderText(`${P}Placeholders.${key}`);
const sel = (key: string) => screen.getByLabelText(`${P}Placeholders.${key}`);

function fillRequired(container: HTMLElement) {
  fireEvent.change(ph('EventName'), { target: { value: 'Night Sprint' } });
  fireEvent.change(sel('Sport'), { target: { value: '3' } });
  fireEvent.change(container.querySelector('input[type="date"]')!, {
    target: { value: '2026-12-10' },
  });
  fireEvent.change(ph('Organizer'), { target: { value: 'OOB' } });
  fireEvent.change(ph('Location'), { target: { value: 'Brno' } });
  fireEvent.change(container.querySelector('input[type="time"]')!, {
    target: { value: '10:00' },
  });
}

const editData = {
  id: 'e1',
  name: 'Existing',
  sportId: 3,
  date: '2026-12-10',
  timezone: 'Europe/Prague',
  organizer: 'OOB',
  location: 'Brno',
  zeroTime: '09:00:00',
  countryCode: 'CZ',
  discipline: 'SPRINT',
  published: true,
} as unknown as Partial<EventFormData>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sports.error = undefined;
  mocks.countries.error = undefined;
  mocks.request.mockImplementation(async (url: string, opts: RequestOptions) =>
    opts.onSuccess?.({
      data: { id: url === ENDPOINTS.eventDetail('e1') ? 'e1' : 'new1' },
    })
  );
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let counter = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${counter++}`);
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => vi.useRealTimers());

function lastRequestBody(url: string): Record<string, unknown> {
  const call = mocks.request.mock.calls.find(
    ([calledUrl]) => calledUrl === url
  ) as [string, RequestOptions] | undefined;
  expect(call).toBeDefined();
  return JSON.parse(String(call?.[1].body)) as Record<string, unknown>;
}

describe('EventForm create', () => {
  it('creates an event and navigates to its settings', async () => {
    const { container } = renderForm();
    fillRequired(container);
    fireEvent.change(ph('Latitude'), { target: { value: '49.2' } });
    fireEvent.change(ph('Longitude'), { target: { value: '16.6' } });
    fireEvent.change(sel('Country'), { target: { value: 'CZ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Create' }));

    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
    const call = mocks.request.mock.calls[0] as [string, RequestOptions];
    expect(call[0]).toBe(ENDPOINTS.events());
    expect(call[1].method).toBe('POST');
    expect(lastRequestBody(ENDPOINTS.events())).toMatchObject({
      name: 'Night Sprint',
      sportId: 3,
      organizer: 'OOB',
      location: 'Brno',
      latitude: 49.2,
      longitude: 16.6,
      countryCode: 'CZ',
      date: '2026-12-10',
      published: false,
    });
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
    expect(mocks.navigate.mock.calls[0]?.[0]).toMatchObject({
      params: { eventId: 'new1' },
    });
  });

  it('validates the event name on blur', async () => {
    renderForm();
    fireEvent.change(ph('EventName'), { target: { value: 'A' } });
    fireEvent.blur(ph('EventName'));
    expect(
      await screen.findByText('Event name must be at least 2 characters')
    ).toBeInTheDocument();
  });

  it('does not save when required fields are missing', async () => {
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Create' }));
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('flags out of range coordinates', async () => {
    renderForm();
    fireEvent.change(ph('Latitude'), { target: { value: '120' } });
    fireEvent.blur(ph('Latitude'));
    fireEvent.change(ph('Longitude'), { target: { value: '-200' } });
    fireEvent.blur(ph('Longitude'));
    expect(
      await screen.findByText('Latitude must be between -90 and 90')
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Longitude must be between -180 and 180')
    ).toBeInTheDocument();
  });

  it('rejects an unparsable zero time', async () => {
    const { container } = renderForm();
    fillRequired(container);
    fireEvent.change(container.querySelector('input[type="time"]')!, {
      target: { value: '' },
    });
    fireEvent.blur(container.querySelector('input[type="time"]')!);
    expect(
      await screen.findByText('Zero time is required')
    ).toBeInTheDocument();
  });

  it('uses a custom submit renderer when provided', () => {
    const renderSubmitButton = vi.fn(() => (
      <button type="submit">custom</button>
    ));
    renderForm({ renderSubmitButton });
    expect(screen.getByText('custom')).toBeInTheDocument();
    expect(renderSubmitButton).toHaveBeenCalledWith(
      expect.objectContaining({ isSubmitting: false })
    );
  });

  it('toasts when reference data fails to load', async () => {
    mocks.sports.error = new Error('sports');
    mocks.countries.error = new Error('countries');
    renderForm();
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Failed to load sports data' })
      )
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Failed to load countries data' })
    );
  });
});

describe('EventForm edit', () => {
  it('prefills and updates via PUT', async () => {
    renderForm({ initialData: editData });
    expect(screen.getByDisplayValue('Existing')).toBeInTheDocument();
    fireEvent.change(screen.getByDisplayValue('Existing'), {
      target: { value: 'Renamed' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));

    await waitFor(() => expect(mocks.request).toHaveBeenCalled());
    const call = mocks.request.mock.calls[0] as [string, RequestOptions];
    expect(call[0]).toBe(ENDPOINTS.eventDetail('e1'));
    expect(call[1].method).toBe('PUT');
    expect(lastRequestBody(ENDPOINTS.eventDetail('e1'))).toMatchObject({
      name: 'Renamed',
      published: true,
      discipline: 'SPRINT',
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('shows API validation errors one by one', async () => {
    mocks.request.mockImplementation(async (_u: string, opts: RequestOptions) =>
      opts.onError?.({ errors: [{ param: 'name', msg: 'taken' }] })
    );
    renderForm({ initialData: editData });
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'name: taken' })
      )
    );
  });

  it('shows a generic error and handles thrown failures', async () => {
    mocks.request.mockImplementationOnce(
      async (_u: string, opts: RequestOptions) =>
        opts.onError?.(new Error('server exploded'))
    );
    renderForm({ initialData: editData });
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'server exploded' })
      )
    );

    mocks.request.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Network error occurred' })
      )
    );
  });
});

describe('EventForm featured image', () => {
  const fileInput = (container: HTMLElement) =>
    container.querySelector('input[type="file"]') as HTMLInputElement;

  function pick(container: HTMLElement, file: File) {
    fireEvent.change(fileInput(container), { target: { files: [file] } });
  }

  it('rejects invalid types and oversized files', () => {
    const { container } = renderForm({ initialData: editData });
    pick(container, new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Organisms.DragDrop.Toast.InvalidFormat',
      })
    );

    const big = new File([new Uint8Array(3 * 1024 * 1024)], 'b.png', {
      type: 'image/png',
    });
    pick(container, big);
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Organisms.DragDrop.Toast.FileTooLarge',
      })
    );
  });

  it('uploads a selected image after saving the event', async () => {
    const { container } = renderForm({ initialData: editData });
    pick(container, new File(['x'], 'a.png', { type: 'image/png' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Form.FeaturedImageRemove',
      })
    );
    pick(container, new File(['x'], 'a.png', { type: 'image/png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        ENDPOINTS.uploadEventImage('e1'),
        expect.objectContaining({ method: 'POST' })
      )
    );
    await waitFor(() => expect(mocks.modify).toHaveBeenCalled());
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Pages.Event.Form.Toast.FeaturedImageUploadSuccess',
      })
    );
  });

  it('reports an upload failure', async () => {
    mocks.request.mockImplementation(
      async (url: string, opts: RequestOptions) =>
        url === ENDPOINTS.uploadEventImage('e1')
          ? opts.onError?.(new Error('x'))
          : opts.onSuccess?.({})
    );
    const { container } = renderForm({ initialData: editData });
    pick(container, new File(['x'], 'a.png', { type: 'image/png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Pages.Event.Form.Toast.FeaturedImageUploadError',
        })
      )
    );
  });

  it('removes a persisted image on save and supports undo', async () => {
    renderForm({
      initialData: { ...editData, featuredImage: '/uploads/e1.png' },
    });
    const remove = () =>
      screen.getByRole('button', {
        name: 'Pages.Event.Form.FeaturedImageRemoveExisting',
      });
    fireEvent.click(remove());
    fireEvent.click(
      screen.getByText('Pages.Event.Form.FeaturedImageUndoRemoval')
    );
    fireEvent.click(remove());
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        ENDPOINTS.deleteEventImage('e1'),
        expect.objectContaining({ method: 'DELETE' })
      )
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Pages.Event.Form.Toast.FeaturedImageRemoveSuccess',
        })
      )
    );
  });

  it('reports a removal failure', async () => {
    mocks.request.mockImplementation(
      async (url: string, opts: RequestOptions) =>
        url === ENDPOINTS.deleteEventImage('e1')
          ? opts.onError?.(new Error('x'))
          : opts.onSuccess?.({})
    );
    renderForm({
      initialData: { ...editData, featuredImage: '/uploads/e1.png' },
    });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Form.FeaturedImageRemoveExisting',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Pages.Event.Form.Toast.FeaturedImageRemoveError',
        })
      )
    );
  });
});

describe('EventForm external import', () => {
  const draft = {
    provider: 'ORIS',
    externalEventId: '8300',
    name: 'Imported Cup',
    sportId: 3,
    date: '2026-11-20T00:00:00Z',
    timezone: 'Europe/Prague',
    organizer: 'Club X',
    location: 'Praha',
    latitude: 50.1,
    longitude: 14.4,
    countryCode: 'cz',
    zeroTime: '10:30',
    discipline: 'MIDDLE',
    ranking: true,
    coefRanking: 1.2,
    published: true,
    hundredthPrecision: true,
    currency: 'CZK',
  };

  const openPanel = () =>
    fireEvent.click(
      screen.getByText('Import from external IS', { selector: 'button' })
    );
  const idInput = () => screen.getByPlaceholderText('e.g. 8300');
  const loadButton = () =>
    screen.getByRole('button', { name: 'Load and prefill form' });

  it('hides the import section when disabled', () => {
    renderForm({ showExternalImportSection: false });
    expect(
      screen.queryByText('Import from external IS', { selector: 'button' })
    ).not.toBeInTheDocument();
  });

  it('prefills the form from a preview and saves the link', async () => {
    mocks.post.mockResolvedValue({ data: draft });
    renderForm();
    openPanel();
    expect(loadButton()).toBeDisabled();
    fireEvent.change(idInput(), { target: { value: ' 8300 ' } });
    fireEvent.click(loadButton());

    await waitFor(() =>
      expect(screen.getByDisplayValue('Imported Cup')).toBeInTheDocument()
    );
    expect(mocks.post).toHaveBeenCalledWith(
      ENDPOINTS.importEventPreview(),
      expect.objectContaining({ provider: 'ORIS', externalEventId: '8300' })
    );
    expect(screen.getByDisplayValue('Club X')).toBeInTheDocument();
    expect(screen.getByDisplayValue('2026-11-20')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Operations.Create' }));
    await waitFor(() => expect(mocks.request).toHaveBeenCalled());
    expect(lastRequestBody(ENDPOINTS.events())).toMatchObject({
      externalSource: 'ORIS',
      externalEventId: '8300',
      countryCode: 'CZ',
      ranking: true,
      coefRanking: 1.2,
      hundredthPrecision: true,
      latitude: 50.1,
    });
  });

  it('reports an invalid preview response and failures', async () => {
    mocks.post.mockResolvedValueOnce({});
    mocks.post.mockRejectedValueOnce(new Error('upstream'));
    renderForm();
    openPanel();
    fireEvent.change(idInput(), { target: { value: '1' } });
    fireEvent.click(loadButton());
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Unable to process imported event data.',
        })
      )
    );
    await waitFor(() => expect(loadButton()).toBeEnabled());
    fireEvent.click(loadButton());
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'upstream' })
      )
    );
  });

  it('requires an Eventor API key', async () => {
    mocks.post.mockResolvedValue({ data: { ...draft, provider: 'EVENTOR' } });
    renderForm();
    openPanel();
    fireEvent.change(screen.getAllByLabelText('select')[0]!, {
      target: { value: 'EVENTOR' },
    });
    fireEvent.change(idInput(), { target: { value: '5' } });
    expect(loadButton()).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('Enter Eventor API key'), {
      target: { value: 'k' },
    });
    expect(loadButton()).toBeEnabled();
    fireEvent.click(loadButton());
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        ENDPOINTS.importEventPreview(),
        expect.objectContaining({ provider: 'EVENTOR', apiKey: 'k' })
      )
    );
  });

  it('searches with debounce and imports the selected result', async () => {
    vi.useFakeTimers();
    mocks.post.mockImplementation(async (url: string) =>
      url === ENDPOINTS.searchExternalEvents()
        ? {
            data: [
              {
                provider: 'ORIS',
                externalEventId: '8300',
                name: 'Imported Cup',
                date: '2026-11-20',
                location: 'Praha',
              },
            ],
          }
        : { data: draft }
    );
    renderForm();
    openPanel();
    fireEvent.change(
      screen.getByPlaceholderText('Type at least 2 characters...'),
      { target: { value: 'Imp' } }
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(screen.getByText('8300 • 2026-11-20 • Praha')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Imported Cup', { selector: 'div' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByDisplayValue('Club X')).toBeInTheDocument();
  });

  it('shows an empty-result hint and a manual search error', async () => {
    mocks.post.mockResolvedValueOnce({ data: [] });
    mocks.post.mockRejectedValueOnce(new Error('rate'));
    renderForm();
    openPanel();
    const search = screen.getByPlaceholderText('Type at least 2 characters...');
    fireEvent.change(search, { target: { value: 'zz' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(
      await screen.findByText('No matching events found.')
    ).toBeInTheDocument();

    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'rate', variant: 'error' })
      )
    );
  });

  it('unlinks an existing external link and sends nulls on save', async () => {
    renderForm({
      initialData: {
        ...editData,
        externalSource: 'ORIS',
        externalEventId: '8300',
      } as unknown as Partial<EventFormData>,
    });
    expect(screen.getByText('ORIS • 8300')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
    expect(
      screen.getByText('This event is not linked to any external system.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Update' }));

    await waitFor(() => expect(mocks.request).toHaveBeenCalled());
    expect(lastRequestBody(ENDPOINTS.eventDetail('e1'))).toMatchObject({
      externalSource: null,
      externalEventId: null,
    });
  });
});
