import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Event } from '@/types';

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  request: vi.fn(),
}));

vi.mock('@/utils/toast', () => ({ toast: mocks.toast }));
vi.mock('@/hooks/useRequest', () => ({
  useRequest: () => ({ request: mocks.request }),
}));
vi.mock('@/components/atoms', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    Experimental: () => null,
    Select: (props: {
      value: string;
      onValueChange: (v: string) => void;
      options: { value: string; label: ReactNode }[];
    }) => (
      <select
        aria-label="mode"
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

import { EventPublishingScheduleCard } from '@/pages/Event/Settings/EventPublishingScheduleCard';
import { pickDateTime } from '../../../utils/pickers';

const t = ((key: string, def?: unknown) =>
  typeof def === 'string' ? def : key) as unknown as TFunction;

const baseEvent = {
  id: 'e1',
  name: 'Sprint',
  sportId: 3,
  date: '2026-12-04T09:00:00.000Z',
  timezone: 'Europe/Prague',
  organizer: 'OOB',
  location: 'Brno',
  published: true,
  splitPublicationMode: 'UNRESTRICTED',
  splitPublicationAt: null,
  resultsOfficialAt: null,
  resultsOfficialManuallySetAt: null,
  externalSource: null,
  externalEventId: null,
} as unknown as Event;

function renderCard(event: Event = baseEvent) {
  const onUpdated = vi.fn();
  render(
    <EventPublishingScheduleCard
      t={t}
      eventId="e1"
      eventData={event}
      onUpdated={onUpdated}
    />
  );
  return { onUpdated };
}

const saveButton = () =>
  screen.getByRole('button', { name: 'Operations.Update' });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.request.mockResolvedValue(undefined);
});

describe('EventPublishingScheduleCard', () => {
  it('disables save until something changes', () => {
    renderCard();
    expect(saveButton()).toBeDisabled();
    fireEvent.click(screen.getByRole('switch'));
    expect(saveButton()).toBeEnabled();
  });

  it('requires a time for scheduled publication', () => {
    renderCard();
    fireEvent.change(screen.getByLabelText('mode'), {
      target: { value: 'SCHEDULED' },
    });

    expect(
      screen.getByText(
        'Publication time is required for scheduled split publication.'
      )
    ).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });

  it('saves a scheduled publication and calls onUpdated', async () => {
    const { onUpdated } = renderCard();
    fireEvent.change(screen.getByLabelText('mode'), {
      target: { value: 'SCHEDULED' },
    });
    await pickDateTime(
      screen.getByLabelText('Split publication time'),
      '2026-12-05T10:30'
    );
    fireEvent.click(saveButton());

    await waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    const [, options] = mocks.request.mock.calls[0] as [
      string,
      { method: string; body: string },
    ];
    expect(options.method).toBe('PUT');
    const body = JSON.parse(options.body) as Record<string, unknown>;
    expect(body.splitPublicationMode).toBe('SCHEDULED');
    expect(body.splitPublicationAt).toBe(
      new Date('2026-12-05T10:30').toISOString()
    );
    expect(body.resultsOfficialManuallySetAt).toBeNull();
  });

  it('marks results official for local events', async () => {
    renderCard();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(saveButton());

    await waitFor(() => expect(mocks.request).toHaveBeenCalled());
    const [, options] = mocks.request.mock.calls[0] as [
      string,
      { body: string },
    ];
    const body = JSON.parse(options.body) as {
      resultsOfficialManuallySetAt: string | null;
      splitPublicationAt: string | null;
    };
    expect(body.resultsOfficialManuallySetAt).toEqual(expect.any(String));
    expect(body.splitPublicationAt).toBeNull();
  });

  it('locks the official switch for externally linked events', () => {
    renderCard({
      ...baseEvent,
      externalSource: 'ORIS',
      externalEventId: '77',
    } as unknown as Event);
    expect(screen.getByRole('switch')).toBeDisabled();
  });

  it('refuses to save when required event data is missing', () => {
    renderCard({ ...baseEvent, location: '' } as unknown as Event);
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(saveButton());

    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
  });

  it('reports request errors and success via the callbacks', async () => {
    mocks.request.mockImplementation(
      async (
        _url: string,
        opts: { onSuccess: () => void; onError: (e: unknown) => void }
      ) => {
        opts.onError({ message: 'boom' });
        opts.onSuccess();
      }
    );
    renderCard();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(saveButton());

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'boom', variant: 'error' })
      )
    );
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'default' })
    );
  });
});
