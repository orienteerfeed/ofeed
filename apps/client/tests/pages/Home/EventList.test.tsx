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
import { EventList } from '../../../src/pages/Home/EventList';
import { EventsOverview } from '../../../src/pages/Home/EventsOverview';
import type { EventsData } from '../../../src/pages/Home/eventsGql';
import { VIEW_MODE_KEY } from '../../../src/pages/Home/eventListUtils';
import { SystemMessageAlerts } from '../../../src/pages/Home/SystemMessageAlerts';
import { connection, DONE, LIVE, UPCOMING, UPCOMING_2 } from './fixtures';

const { view, query } = vi.hoisted(() => ({
  view: { inView: true },
  query: {
    pages: [] as EventsData[],
    fetchMore: vi.fn(),
    messages: [] as { id: string; severity: string; message: string }[],
    messagesError: undefined as Error | undefined,
  },
}));

vi.mock('react-intersection-observer', () => ({
  useInView: () => ({ ref: () => undefined, inView: view.inView }),
}));
vi.mock('../../../src/components/organisms', () => ({
  Alert: ({
    children,
    severity,
  }: {
    children: ReactNode;
    severity: string;
  }) => (
    <div role="alert" data-severity={severity}>
      {children}
    </div>
  ),
}));
vi.mock('../../../src/pages/Home/EventListDisplay', async () => {
  const actual = await vi.importActual<
    typeof import('../../../src/pages/Home/EventListDisplay')
  >('../../../src/pages/Home/EventListDisplay');
  return {
    ...actual,
    EventCollection: ({
      events,
    }: {
      events: { id: string; name: string }[];
    }) => (
      <ul>
        {events.map(event => (
          <li key={event.id} data-event-id={event.id}>
            {event.name}
          </li>
        ))}
      </ul>
    ),
  };
});
vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: { definitions: { name?: { value: string } }[] }) => {
    if (doc.definitions[0]?.name?.value !== 'Events') {
      return {
        data: { activeSystemMessages: query.messages },
        error: query.messagesError,
      };
    }
    return {
      data: query.pages[0],
      loading: false,
      error: undefined,
      fetchMore: query.fetchMore,
    };
  },
}));

const t = ((key: string) => key) as TFunction;

beforeEach(() => {
  view.inView = true;
  localStorage.setItem(VIEW_MODE_KEY, 'card');
  query.pages = [connection([UPCOMING], true)];
  query.fetchMore = vi.fn(
    async ({
      updateQuery,
    }: {
      updateQuery: (
        prev: EventsData,
        next: { fetchMoreResult: EventsData }
      ) => EventsData;
    }) => {
      const merged = updateQuery(query.pages[0]!, {
        fetchMoreResult: connection([UPCOMING_2]),
      });
      expect(updateQuery(query.pages[0]!, {} as never)).toBe(query.pages[0]);
      return { data: merged };
    }
  );
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollBy = vi.fn();
  window.scrollTo = vi.fn();
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

describe('EventList', () => {
  it('loads the next page when the sentinel is in view', async () => {
    render(<EventList t={t} filter="upcoming" />);
    expect(screen.getByText('Night Cup')).toBeInTheDocument();
    await waitFor(() => expect(query.fetchMore).toHaveBeenCalled());
    expect(query.fetchMore.mock.calls[0]?.[0].variables).toMatchObject({
      filter: 'UPCOMING',
      after: 'up-1',
    });
    await act(async () => {
      fireEvent.scroll(window);
    });
  });

  it('does not schedule the pagination delay if the fetch settles after unmount', async () => {
    vi.useFakeTimers();
    const page = Promise.withResolvers<{ data: EventsData }>();
    query.fetchMore = vi.fn(() => page.promise);
    const { unmount } = render(<EventList t={t} filter="upcoming" />);
    expect(query.fetchMore).toHaveBeenCalledOnce();
    unmount();

    const pending = vi.getTimerCount();
    await act(async () => page.resolve({ data: connection([UPCOMING_2]) }));
    expect(vi.getTimerCount()).toBe(pending);
  });

  it('cancels the scheduled pagination delay on unmount', async () => {
    vi.useFakeTimers();
    const { unmount } = render(<EventList t={t} filter="upcoming" />);
    await act(async () => {});
    const pending = vi.getTimerCount();
    expect(pending).toBeGreaterThan(0);

    unmount();
    expect(vi.getTimerCount()).toBe(pending - 1);
  });

  it('keeps the pagination indicator visible for 300 ms while mounted', async () => {
    vi.useFakeTimers();
    const { rerender } = render(<EventList t={t} filter="upcoming" />);
    await act(async () => {});
    view.inView = false;
    rerender(<EventList t={t} filter="upcoming" />);

    act(() => vi.advanceTimersByTime(299));
    expect(
      screen.getByText('Pages.Home.Infinite.LoadingMore')
    ).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(
      screen.getByText('Pages.Home.Infinite.ScrollMore')
    ).toBeInTheDocument();
  });

  it('preloads every page in map mode', async () => {
    localStorage.setItem(VIEW_MODE_KEY, 'map');
    view.inView = false;
    render(<EventList t={t} filter="all" />);
    await waitFor(() => expect(query.fetchMore).toHaveBeenCalled());
  });

  it('logs failed page loads', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    query.fetchMore = vi.fn(async () => {
      throw new Error('offline');
    });
    render(<EventList t={t} filter="recent" />);
    await waitFor(() => expect(consoleError).toHaveBeenCalled());
    consoleError.mockRestore();
  });

  it('shows the end state when every event is loaded', () => {
    query.pages = [connection([UPCOMING])];
    view.inView = false;
    render(<EventList t={t} filter="ongoing" />);
    expect(
      screen.getByText('Pages.Home.Infinite.AllLoaded')
    ).toBeInTheDocument();
  });
});

describe('EventsOverview', () => {
  it('lists LIVE first and loads more recent events', async () => {
    query.pages = [connection([UPCOMING, LIVE, DONE], true)];
    const onTabChange = vi.fn();
    render(<EventsOverview t={t} onTabChange={onTabChange} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Championship Sprint');
    await waitFor(() => expect(query.fetchMore).toHaveBeenCalled());
    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Event.Overview.SeeAll/ })
    );
    expect(onTabChange).toHaveBeenCalledWith('all');
  });

  it('preloads in map mode and logs failures', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    localStorage.setItem(VIEW_MODE_KEY, 'map');
    view.inView = false;
    query.fetchMore = vi.fn(async () => {
      throw new Error('offline');
    });
    render(<EventsOverview t={t} onTabChange={vi.fn()} />);
    await waitFor(() => expect(consoleError).toHaveBeenCalled());
    consoleError.mockRestore();
  });
});

describe('SystemMessageAlerts', () => {
  it.each([
    ['SUCCESS', 'success'],
    ['WARNING', 'warning'],
    ['ERROR', 'error'],
    ['INFO', 'info'],
  ])('maps %s to the %s alert', (severity, expected) => {
    query.messages = [{ id: '1', severity, message: 'Hello' }];
    query.messagesError = undefined;
    render(<SystemMessageAlerts />);
    expect(screen.getByRole('alert')).toHaveAttribute(
      'data-severity',
      expected
    );
  });

  it('renders nothing without messages', () => {
    query.messages = [];
    const { container } = render(<SystemMessageAlerts />);
    expect(container).toBeEmptyDOMElement();
  });
});
