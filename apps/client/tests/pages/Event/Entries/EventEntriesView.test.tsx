import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Event } from '@/types/event';

const state = vi.hoisted(() => ({
  availability: undefined as undefined | Record<string, unknown>,
  isLoading: false,
  isError: false,
  stats: undefined as undefined | Record<string, number>,
  statsLoading: false,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/components/organisms', () => ({
  CountdownTimer: () => <div data-testid="countdown" />,
}));
vi.mock('@/pages/Event/Entries/entries.hooks', () => ({
  useEventEntryAvailability: () => ({
    data: state.availability,
    isLoading: state.isLoading,
    isError: state.isError,
  }),
  useEventEntryStats: () => ({
    data: state.stats,
    isLoading: state.statsLoading,
  }),
}));
vi.mock('@/pages/Event/Entries/EntryClassCard', () => ({
  EntryClassCard: ({
    entryClass,
    onSelect,
  }: {
    entryClass: { id: number; name: string };
    onSelect: (c: unknown) => void;
  }) => (
    <button onClick={() => onSelect(entryClass)}>
      class-{entryClass.name}
    </button>
  ),
}));
vi.mock('@/pages/Event/Entries/EntryFormDialog', () => ({
  EntryFormDialog: ({
    open,
    entryClass,
  }: {
    open: boolean;
    entryClass: { name: string } | null;
  }) => (open ? <div>dialog-{entryClass?.name}</div> : null),
}));

import { EventEntriesView } from '@/pages/Event/Entries/EventEntriesView';

const event = {
  id: 'e1',
  name: 'Sprint',
  sportId: 3,
  entriesOpenAt: null,
  entriesCloseAt: null,
} as unknown as Event;

function availability(overrides: Record<string, unknown> = {}) {
  return {
    entriesOpenAt: null,
    entriesCloseAt: null,
    currency: { code: 'CZK' },
    classes: [
      { id: 1, name: 'H21', isFull: false },
      { id: 2, name: 'D21', isFull: true },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  state.availability = availability();
  state.isLoading = false;
  state.isError = false;
  state.stats = undefined;
  state.statsLoading = false;
});

afterEach(() => vi.useRealTimers());

describe('EventEntriesView', () => {
  it('renders skeletons while loading', () => {
    state.isLoading = true;
    state.availability = undefined;
    const { container } = render(<EventEntriesView event={event} />);
    expect(container.querySelectorAll('.h-32')).toHaveLength(6);
  });

  it('shows an error when availability fails', () => {
    state.isError = true;
    render(<EventEntriesView event={event} />);
    expect(
      screen.getByText('Pages.Event.Entries.LoadError')
    ).toBeInTheDocument();
  });

  it('lists only non-full classes and opens the dialog on select', () => {
    state.availability = availability({
      entriesCloseAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    render(<EventEntriesView event={event} />);

    expect(screen.queryByText('class-D21')).not.toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Entries.ClosesAt')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('class-H21'));
    expect(screen.getByText('dialog-H21')).toBeInTheDocument();
  });

  it('reports when every class is full', () => {
    state.availability = availability({
      classes: [{ id: 2, name: 'D21', isFull: true }],
    });
    render(<EventEntriesView event={event} />);
    expect(
      screen.getByText('Pages.Event.Entries.AllClassesFull')
    ).toBeInTheDocument();
  });

  it('shows a countdown before entries open', () => {
    state.availability = availability({
      entriesOpenAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    render(<EventEntriesView event={event} />);
    expect(screen.getByText('Pages.Event.Entries.OpensIn')).toBeInTheDocument();
    expect(screen.getByTestId('countdown')).toBeInTheDocument();
  });

  it('switches to open live when the open boundary passes', () => {
    vi.useFakeTimers();
    state.availability = availability({
      entriesOpenAt: new Date(Date.now() + 5_000).toISOString(),
    });
    render(<EventEntriesView event={event} />);
    expect(screen.getByTestId('countdown')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    expect(screen.queryByTestId('countdown')).not.toBeInTheDocument();
    expect(screen.getByText('class-H21')).toBeInTheDocument();
  });

  it('shows the closed summary with stats', () => {
    state.availability = availability({
      entriesCloseAt: new Date(Date.now() - 1000).toISOString(),
    });
    state.stats = { entriesCount: 12, changesCount: 4 };
    render(<EventEntriesView event={event} />);
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });

  it('shows placeholders while stats load', () => {
    state.availability = availability({
      entriesCloseAt: new Date(Date.now() - 1000).toISOString(),
    });
    state.statsLoading = true;
    render(<EventEntriesView event={event} />);
    expect(screen.getAllByText('…')).toHaveLength(2);
  });
});

