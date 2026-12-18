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

import type { EventFormData } from '@/types';

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  request: vi.fn(),
  toast: vi.fn(),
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
      value: string;
      onValueChange: (v: string) => void;
      options: { value: string; label: ReactNode }[];
    }) => (
      <select
        aria-label="provider"
        value={props.value}
        onChange={e => props.onValueChange(e.target.value)}
      >
        {props.options.map(o => (
          <option key={o.value} value={o.value}>
            {o.value}
          </option>
        ))}
      </select>
    ),
  };
});

import { EventExternalLinkCard } from '@/pages/Event/Settings/EventExternalLinkCard';

const t = ((key: string, def?: unknown) => {
  if (typeof def === 'string') return def;
  if (def && typeof def === 'object' && 'defaultValue' in def)
    return String((def as { defaultValue: string }).defaultValue);
  return key;
}) as unknown as TFunction;

const baseData = {
  name: 'Sprint',
  sportId: 3,
  date: '2026-12-04T09:00:00.000Z',
  timezone: 'Europe/Prague',
  organizer: 'OOB',
  location: 'Brno',
  ranking: false,
  published: true,
} as unknown as Partial<EventFormData>;

const linkedData = {
  ...baseData,
  externalSource: 'ORIS',
  externalEventId: '8300',
} as unknown as Partial<EventFormData>;

function renderCard(initialData: Partial<EventFormData> | null = baseData) {
  const onUpdated = vi.fn();
  render(
    <EventExternalLinkCard
      t={t}
      eventId="e1"
      initialData={initialData}
      onUpdated={onUpdated}
    />
  );
  return { onUpdated };
}

const idInput = () => screen.getByPlaceholderText('e.g. 8300');
const searchInput = () =>
  screen.getByPlaceholderText('Type at least 2 characters...');
const saveButton = () => screen.getByRole('button', { name: 'Save link' });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.request.mockResolvedValue(undefined);
});

afterEach(() => vi.useRealTimers());

describe('EventExternalLinkCard link state', () => {
  it('shows no link and a disabled save by default', () => {
    renderCard();
    expect(
      screen.getByText('This event is not linked to any external system.')
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('shows the current link and offers sync only when unchanged', () => {
    renderCard(linkedData);
    expect(screen.getByText('ORIS • 8300')).toBeInTheDocument();
    const sync = screen.getByRole('button', {
      name: 'Synchronize official results',
    });
    expect(sync).toBeEnabled();

    fireEvent.change(idInput(), { target: { value: '9000' } });
    expect(sync).toBeDisabled();
    expect(
      screen.getByText(
        'Save external link changes before synchronizing official results.'
      )
    ).toBeInTheDocument();
  });
});

describe('EventExternalLinkCard saving', () => {
  it('saves a new link and notifies the parent', async () => {
    mocks.request.mockImplementation(
      async (_url: string, opts: { onSuccess: () => void }) => opts.onSuccess()
    );
    const { onUpdated } = renderCard();
    fireEvent.change(idInput(), { target: { value: ' 8300 ' } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    const [, options] = mocks.request.mock.calls[0] as [
      string,
      { method: string; body: string },
    ];
    expect(options.method).toBe('PUT');
    expect(JSON.parse(options.body)).toMatchObject({
      name: 'Sprint',
      externalSource: 'ORIS',
      externalEventId: '8300',
      published: true,
    });
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'External event link saved successfully.',
      })
    );
  });

  it('removes a link after unlink and save', async () => {
    mocks.request.mockImplementation(
      async (_url: string, opts: { onSuccess: () => void }) => opts.onSuccess()
    );
    renderCard(linkedData);
    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description:
          'External event link will be removed after saving the event.',
      })
    );
    fireEvent.click(saveButton());

    await waitFor(() => expect(mocks.request).toHaveBeenCalled());
    const [, options] = mocks.request.mock.calls[0] as [
      string,
      { body: string },
    ];
    expect(JSON.parse(options.body)).toMatchObject({
      externalSource: null,
      externalEventId: null,
    });
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'External event link removed successfully.',
      })
    );
  });

  it('refuses to save when the event data is incomplete', () => {
    renderCard({ ...baseData, location: '' } as Partial<EventFormData>);
    fireEvent.change(idInput(), { target: { value: '1' } });
    fireEvent.click(saveButton());
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
  });

  it('shows request errors', async () => {
    mocks.request.mockImplementation(
      async (_url: string, opts: { onError: (e: unknown) => void }) =>
        opts.onError({ message: 'denied' })
    );
    renderCard();
    fireEvent.change(idInput(), { target: { value: '1' } });
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'denied', variant: 'error' })
      )
    );
  });
});

describe('EventExternalLinkCard sync', () => {
  it('reports found official results', async () => {
    mocks.post.mockResolvedValue({ data: { status: 'OFFICIAL' } });
    const { onUpdated } = renderCard(linkedData);
    fireEvent.click(
      screen.getByRole('button', { name: 'Synchronize official results' })
    );
    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Official results were found and synchronized.',
      })
    );
  });

  it('reports not found and failures', async () => {
    mocks.post.mockResolvedValueOnce({ data: { status: 'NOT_FOUND' } });
    mocks.post.mockRejectedValueOnce(new Error('upstream down'));
    renderCard(linkedData);
    const sync = () =>
      screen.getByRole('button', { name: 'Synchronize official results' });

    fireEvent.click(sync());
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Official results are not available yet.',
        })
      )
    );
    await waitFor(() => expect(sync()).toBeEnabled());
    fireEvent.click(sync());
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'upstream down',
          variant: 'error',
        })
      )
    );
  });
});

describe('EventExternalLinkCard search', () => {
  const result = {
    provider: 'ORIS',
    externalEventId: '555',
    name: 'Night Sprint',
    date: '2026-12-10',
    location: 'Praha',
  };

  it('searches after the debounce and selects a result', async () => {
    vi.useFakeTimers();
    mocks.post.mockResolvedValue({ data: [result] });
    renderCard();

    fireEvent.change(searchInput(), { target: { value: 'Night' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(mocks.post).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ provider: 'ORIS', query: 'Night', limit: 8 })
    );
    expect(screen.getByText('555 • 2026-12-10 • Praha')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Night Sprint'));
    expect(idInput()).toHaveValue('555');
    expect(searchInput()).toHaveValue('Night Sprint');
  });

  it('does not search for short queries', async () => {
    vi.useFakeTimers();
    renderCard();
    fireEvent.change(searchInput(), { target: { value: 'N' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(mocks.post).not.toHaveBeenCalled();
  });

  it('shows an error toast for a failing manual search', async () => {
    mocks.post.mockRejectedValue(new Error('rate limited'));
    renderCard();
    fireEvent.change(searchInput(), { target: { value: 'Night' } });
    fireEvent.keyDown(searchInput(), { key: 'Enter' });
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'rate limited',
          variant: 'error',
        })
      )
    );
  });

  it('requires an API key for Eventor', async () => {
    renderCard();
    fireEvent.change(screen.getByLabelText('provider'), {
      target: { value: 'EVENTOR' },
    });
    expect(searchInput()).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText('Enter Eventor API key'), {
      target: { value: 'key-123' },
    });
    expect(searchInput()).toBeEnabled();
    mocks.post.mockResolvedValue({ data: [] });
    fireEvent.change(searchInput(), { target: { value: 'Night' } });
    fireEvent.keyDown(searchInput(), { key: 'Enter' });
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ provider: 'EVENTOR', apiKey: 'key-123' })
      )
    );
  });
});
