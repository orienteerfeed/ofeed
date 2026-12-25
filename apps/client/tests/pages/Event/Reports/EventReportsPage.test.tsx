import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '../../../utils/translate';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  data: undefined as unknown,
  error: undefined as Error | undefined,
  skipped: false,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: translate,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('@apollo/client/react', () => ({
  useQuery: (_query: unknown, options: { skip?: boolean }) => {
    state.skipped = options.skip ?? false;
    return {
      data: options.skip ? undefined : state.data,
      error: state.error,
      loading: false,
      refetch: vi.fn(),
    };
  },
}));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({
    event: {
      name: 'Test Race',
      slug: 'test-race',
      date: '2026-06-01T08:00:00.000Z',
      timezone: 'Europe/Prague',
    },
  }),
}));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    loading: false,
    can: (permission: string) => state.permissions.includes(permission),
  }),
}));
vi.mock('@/pages/Event/Office/useOfficeData', () => ({
  useCashdeskSessions: () => ({ data: undefined, error: null }),
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

import { EventReportsPage } from '@/pages/Event/Reports/EventReportsPage';

const report = {
  eventReport: {
    type: 'START_LIST',
    generatedAt: '2026-06-01T10:00:00.000Z',
    timezone: 'Europe/Prague',
    zeroTime: '2026-06-01T07:00:00.000Z',
    resultsOfficialAt: null,
    classes: [
      {
        id: 1,
        name: 'D21',
        length: null,
        climb: null,
        controlsCount: null,
        resultListMode: null,
        startPlace: null,
        teams: false,
        controls: [],
      },
    ],
    competitors: [
      {
        id: 1,
        classId: 1,
        firstname: 'Ada',
        lastname: 'Alpha',
        organisation: null,
        registration: 'AAA0001',
        card: 1,
        bibNumber: null,
        startTime: '2026-06-01T08:00:00.000Z',
        team: null,
        leg: null,
        status: 'Inactive',
        timeSeconds: null,
        rank: null,
        timeBehindSeconds: null,
        onCourse: null,
        lastControl: null,
      },
    ],
    vacancies: [{ classId: 1, startTime: '2026-06-01T08:02:00.000Z' }],
    payments: [],
  },
};

const show = (search = {}) => {
  const onSearchChange = vi.fn();
  render(
    <EventReportsPage
      eventId="race"
      search={search}
      onSearchChange={onSearchChange}
    />
  );
  return onSearchChange;
};

describe('EventReportsPage', () => {
  beforeEach(() => {
    state.permissions = ['reports.print', 'startlist.read', 'results.read'];
    state.data = report;
    state.error = undefined;
  });

  it('offers only reports whose data the user may read', () => {
    show();
    expect(screen.getByRole('button', { name: 'Start list' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      screen.queryByRole('button', { name: 'Outstanding payments' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'D21' })).toBeInTheDocument();
  });

  it('loads nothing without the print permission', () => {
    state.permissions = ['startlist.read'];
    show();
    expect(screen.getByRole('alert')).toHaveTextContent(/permission/);
    expect(state.skipped).toBe(true);
  });

  it('does not show the previous report under another title', () => {
    show({ report: 'results' });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print' })).toBeDisabled();
  });

  it('prints with a file name and restores the page title', () => {
    document.title = 'OFeed';
    let printed = '';
    vi.stubGlobal('print', () => {
      printed = document.title;
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(printed).toBe('start-list-test-race');
    expect(document.title).toBe('OFeed');
    vi.unstubAllGlobals();
  });

  it('keeps the other choices when the report changes', () => {
    const onSearchChange = show({ classId: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Results' }));
    expect(onSearchChange).toHaveBeenCalledWith({
      classId: 1,
      report: 'results',
    });
  });

  it('flows the sheet into the chosen columns and offers column breaks only then', () => {
    show({ columns: 2 });
    expect(screen.getByRole('article')).toHaveClass('report-sheet--columns');
    expect(
      screen.getByRole('option', { name: 'In a new column' })
    ).toBeInTheDocument();
  });

  it('takes a new column in a single column for a new page', () => {
    show({ breaks: 'column' });
    expect(screen.getByRole('article')).toHaveClass('report-sheet--break-page');
    expect(
      screen.queryByRole('option', { name: 'In a new column' })
    ).not.toBeInTheDocument();
  });

  it('offers the automatic break for any number of columns', () => {
    show({ breaks: 'auto' });
    expect(screen.getByRole('article')).toHaveClass('report-sheet--break-auto');
    expect(screen.getByLabelText('New group')).toHaveValue('auto');
  });

  it('keeps the older paged link working', () => {
    show({ pages: true });
    expect(screen.getByRole('article')).toHaveClass('report-sheet--break-page');
  });

  it('writes the layout choices to the search', () => {
    const onSearchChange = show();
    fireEvent.change(screen.getByLabelText('Columns'), {
      target: { value: '2' },
    });
    expect(onSearchChange).toHaveBeenLastCalledWith({ columns: 2 });
    fireEvent.change(screen.getByLabelText('Start time format'), {
      target: { value: 'relative' },
    });
    expect(onSearchChange).toHaveBeenLastCalledWith({ time: 'relative' });
    fireEvent.click(screen.getByLabelText('Show vacant start slots'));
    expect(onSearchChange).toHaveBeenLastCalledWith({ vacant: true });
  });

  it('lists vacant slots and relative times on request', () => {
    show({ vacant: true, time: 'relative' });
    expect(screen.getByText('vacant slot')).toBeInTheDocument();
    expect(screen.getByText('62:00')).toBeInTheDocument();
  });

  it('offers columns but no start time or vacant slots for the results', () => {
    show({ report: 'results' });
    expect(screen.getByLabelText('Columns')).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Start time format')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Show vacant start slots')
    ).not.toBeInTheDocument();
  });

  it('shows a load error instead of an empty sheet', () => {
    state.data = undefined;
    state.error = new Error('boom');
    show();
    expect(screen.getByRole('alert')).toHaveTextContent('boom');
  });
});
