import { fireEvent, render, screen, within } from '@testing-library/react';
import type { DocumentNode } from 'graphql';
import type { TFunction } from 'i18next';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClassIndividualSplit } from '../../../src/pages/Event/ClassIndividualSplit';
import { ClassSelect } from '../../../src/pages/Event/ClassSelect';
import { EventSplitsView } from '../../../src/pages/Event/EventSplitsView';
import {
  getSplitChartLineStyle,
  SplitChart,
} from '../../../src/pages/Event/SplitChart';
import { SplitDuel } from '../../../src/pages/Event/SplitDuel';
import { SplitTable } from '../../../src/pages/Event/SplitTable';
import type { Event } from '../../../src/types/event';

interface TooltipContentProps {
  active?: boolean;
  payload?: Array<{
    dataKey: string;
    value: number;
    payload: Record<string, unknown> | undefined;
  }>;
}

const mocks = vi.hoisted(() => ({
  results: {} as Record<string, unknown>,
  refetch: vi.fn(),
  navigate: vi.fn(),
  chartData: [] as Array<Record<string, unknown>>,
  favoriteIds: null as ReadonlySet<number> | null,
  search: {} as { splitView?: string },
}));

vi.mock(
  '../../../src/pages/Event/EventFavoritesProvider',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('../../../src/pages/Event/EventFavoritesProvider')
    >()),
    useEventFavorites: () =>
      mocks.favoriteIds
        ? {
            eventId: 'e1',
            ids: mocks.favoriteIds,
            authenticated: false,
            loading: false,
            pending: false,
            toggle: vi.fn(),
          }
        : null,
  })
);

const operationName = (query: DocumentNode): string => {
  const definition = query.definitions[0];
  return definition && 'name' in definition && definition.name
    ? definition.name.value
    : '';
};

vi.mock('@apollo/client/react', () => ({
  useQuery: (query: DocumentNode, options?: { skip?: boolean }) => ({
    ...(options?.skip
      ? { data: undefined }
      : (mocks.results[operationName(query)] ?? { data: undefined })),
    refetch: mocks.refetch,
  }),
  useSubscription: (query: DocumentNode, options?: { skip?: boolean }) =>
    options?.skip
      ? { data: undefined, loading: false }
      : (mocks.results[operationName(query)] ?? { data: undefined }),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
  useSearch: () => mocks.search,
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({
  useUser: () => null,
  useIsAuthenticated: () => false,
}));
vi.mock('@/components/organisms', () => ({
  Alert: ({
    children,
    title,
  }: {
    children?: React.ReactNode;
    title?: string;
  }) => (
    <div role="alert">
      {title}
      {children}
    </div>
  ),
  CountdownTimer: () => <span>countdown</span>,
}));
vi.mock('../../../src/pages/Event/MobileClubName', () => ({
  MobileClubName: () => null,
}));

// Recharts needs real layout; render its series as plain elements instead.
vi.mock('recharts', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    ResponsiveContainer: Pass,
    CartesianGrid: () => null,
    XAxis: (props: { tickFormatter?: (v: unknown, i: number) => string }) => (
      <span data-testid="x-axis">{props.tickFormatter?.(0, 0)}</span>
    ),
    YAxis: (props: { tickFormatter?: (v: number) => string }) => (
      <span data-testid="y-axis">{props.tickFormatter?.(65)}</span>
    ),
    LineChart: ({
      children,
      data,
    }: {
      children?: React.ReactNode;
      data: Array<Record<string, unknown>>;
    }) => {
      mocks.chartData = data;
      return <div data-testid="line-chart">{children}</div>;
    },
    Line: ({
      dataKey,
      stroke,
      strokeDasharray,
    }: {
      dataKey: string;
      stroke: string;
      strokeDasharray: string;
    }) => (
      <span
        data-testid="line"
        data-key={dataKey}
        data-stroke={stroke}
        data-dash={strokeDasharray}
      />
    ),
    Tooltip: ({ content }: { content: React.ReactElement }) => (
      <div data-testid="tooltip">
        {React.cloneElement(
          content as React.ReactElement<TooltipContentProps>,
          {
            active: true,
            payload: [
              { dataKey: '1', value: 0, payload: mocks.chartData[1] },
              { dataKey: '2', value: 5, payload: mocks.chartData[1] },
              { dataKey: 'missing', value: 5, payload: mocks.chartData[1] },
            ],
          }
        )}
      </div>
    ),
  };
});

const t = ((key: string) => key) as unknown as TFunction;

const runner = (
  id: string,
  times: number[],
  overrides: Record<string, unknown> = {}
) => ({
  id,
  firstname: 'Jan',
  lastname: `Runner${id}`,
  organisation: `Club ${id}`,
  status: 'OK',
  time: times.at(-1)! + 60,
  splits: times.map((time, index) => ({
    controlCode: String(31 + index),
    time,
  })),
  ...overrides,
});

// Cumulative times over eight controls; runner 3 loses heavily on leg five.
const legs = (offsets: number[]) =>
  offsets.reduce<number[]>(
    (times, offset, index) => [...times, (times[index - 1] ?? 0) + 60 + offset],
    []
  );
const field = [
  runner('1', legs([0, 0, 0, 0, 0, 0, 0, 0])),
  runner('2', legs([2, 1, 3, 2, 1, 2, 3, 1])),
  runner('3', legs([1, 2, 1, 2, 240, 1, 2, 1])),
  runner('4', legs([3, 2, 1, 3, 2, 1, 2, 3])),
  runner('5', legs([1, 3, 2, 1, 3, 2, 1, 2])),
  runner('6', legs([2, 2, 2, 2, 2, 2, 2, 2]), {
    status: 'MissingPunch',
    time: undefined,
  }),
];

describe('getSplitChartLineStyle', () => {
  it('cycles token colours and adds dash patterns beyond five series', () => {
    expect(getSplitChartLineStyle(0)).toEqual({
      color: 'var(--chart-1)',
      dash: 'none',
    });
    expect(getSplitChartLineStyle(6)).toEqual({
      color: 'var(--chart-2)',
      dash: '6 3',
    });
    expect(getSplitChartLineStyle(-3).color).toBe('var(--chart-1)');
  });
});

describe('SplitChart', () => {
  it('draws token-coloured lines, tooltip and runner toggles', () => {
    render(
      <SplitChart
        competitors={field}
        courseDistances={{
          totalLength: 1000,
          controls: [
            { controlCode: '31', distance: 200 },
            { controlCode: '32', distance: 500 },
            { controlCode: '33', distance: 800 },
          ],
        }}
      />
    );
    const lines = screen.getAllByTestId('line');
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.dataset.stroke).toMatch(/^var\(--chart-[1-5]\)$/);
    }
    expect(screen.getByTestId('tooltip')).toHaveTextContent('Runner1');
    expect(screen.getByTestId('y-axis')).toHaveTextContent('+1:05');

    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Splits.SelectNone' })
    );
    expect(screen.queryAllByTestId('line')).toHaveLength(0);
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Splits.SelectAll' })
    );
    expect(screen.getAllByTestId('line')).toHaveLength(field.length);
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    expect(screen.getAllByTestId('line')).toHaveLength(field.length - 1);

    fireEvent.mouseDown(
      screen.getByRole('tab', { name: 'Pages.Event.Splits.CompareToFastest' })
    );
    expect(
      screen.getByText('Pages.Event.Splits.ChartTitleFastest')
    ).toBeInTheDocument();
  });

  it('shows loading, error and empty states', () => {
    const view = render(<SplitChart competitors={[]} isLoading />);
    expect(
      screen.getByText('Pages.Event.Splits.LoadingChart')
    ).toBeInTheDocument();
    view.rerender(<SplitChart competitors={[]} error={new Error('down')} />);
    expect(screen.getByRole('alert')).toHaveTextContent('down');
    view.rerender(<SplitChart competitors={[]} error="plain" />);
    expect(screen.getByRole('alert')).toHaveTextContent('plain');
    view.rerender(<SplitChart competitors={[]} />);
    // Same titled no-data alert as the table and duel views.
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Alert.EventDataNotAvailableTitle'
    );
  });
});

describe('SplitTable', () => {
  it('marks fastest, leading and deviating splits with data state', () => {
    render(<SplitTable competitors={field} />);
    const table = screen.getByRole('table');
    expect(
      table.querySelectorAll('[data-split-time="leg"][data-state="fastest"]')
        .length
    ).toBeGreaterThan(0);
    expect(
      table.querySelectorAll(
        '[data-split-time="cumulative"][data-state="leading"]'
      ).length
    ).toBeGreaterThan(0);
    expect(
      table.querySelector('[data-split-time="leg"][data-state^="loss-"]')
    ).not.toBeNull();

    // Headers show the control code only.
    const headers = within(table)
      .getAllByRole('columnheader')
      .map(cell => cell.textContent ?? '');
    expect(headers.some(text => text.startsWith('31'))).toBe(true);
    expect(headers.some(text => /\d+ \(\d+\)/.test(text))).toBe(false);
  });

  it('ranks the final leg and shows the finish time below it', () => {
    const times = legs([0, 0, 0]);
    render(
      <SplitTable
        competitors={[
          runner('1', times, { time: times.at(-1)! + 45 }),
          runner('2', times, { time: times.at(-1)! + 52 }),
        ]}
      />
    );
    const table = screen.getByRole('table');
    expect(
      table.querySelector('[data-split-time="final"][data-state="fastest"]')
    ).toHaveTextContent('0:45(1)');
    // Like other controls, the second line is the cumulative (finish) time.
    const finishes = Array.from(
      table.querySelectorAll('[data-split-time="finish"]')
    ).map(cell => cell.textContent);
    expect(finishes).toEqual(['3:45(1)', '3:52(2)']);
    expect(
      table.querySelector('[data-split-time="finish"][data-state="leading"]')
    ).not.toBeNull();
  });

  it('compares hovered times with favourites in one tooltip layout', async () => {
    mocks.favoriteIds = new Set([2]);
    try {
      const times = legs([0, 0, 0]);
      render(
        <SplitTable
          competitors={[
            runner('1', times, { time: times.at(-1)! + 45 }),
            runner('2', legs([5, 0, 0]), { time: times.at(-1)! + 50 }),
          ]}
        />
      );
      const cumulative = screen
        .getAllByRole('row')[1]!
        .querySelector('[data-split-time="cumulative"]')!;
      fireEvent.focus(cumulative);
      await screen.findAllByText('Pages.Event.Splits.TooltipFavorites');
      const list = document.querySelector('[data-tooltip-favorites]')!;
      expect(list).toHaveTextContent('Runner2 Jan');
      expect(list).toHaveTextContent('−0:05');
    } finally {
      mocks.favoriteIds = null;
    }
  });

  it('fills the container width when there are few controls', () => {
    render(<SplitTable competitors={field} />);
    expect(screen.getByRole('table').style.width).toMatch(/^max\(100%, /);
  });

  it('shows reset sort only after sorting', () => {
    render(<SplitTable competitors={field} />);
    expect(
      screen.queryByRole('button', { name: 'Pages.Event.Splits.ResetSort' })
    ).toBeNull();
    fireEvent.click(
      within(screen.getByRole('table')).getByRole('button', {
        name: 'Pages.Event.Splits.Finish',
      })
    );
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Splits.ResetSort' })
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table'))
        .getByRole('button', { name: 'Pages.Event.Splits.Finish' })
        .closest('th')
    ).toHaveAttribute('aria-sort', 'ascending');
  });

  it('sorts by every column and resets the sort', () => {
    render(<SplitTable competitors={field} />);
    const table = screen.getByRole('table');
    for (const name of [
      '#',
      'Pages.Event.Splits.Finish',
      'Pages.Event.Splits.Loss',
      '31',
      'Pages.Event.Splits.FinalLeg',
    ]) {
      const button = within(table).getByRole('button', { name });
      fireEvent.click(button);
      fireEvent.click(button);
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Splits.ResetSort' })
    );
  });

  it('shows the error state', () => {
    render(<SplitTable competitors={[]} error={new Error('nope')} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Splits.ErrorLoadingTimes'
    );
  });
});

describe('SplitDuel', () => {
  it('compares selected runners with non-colour state markers', () => {
    render(<SplitDuel competitors={field} classId={1} active />);
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[2]!);
    const duel = screen.getByRole('table', {
      name: 'Pages.Event.Splits.Duel.Title',
    });
    expect(duel.querySelector('[data-state="fastest"]')).not.toBeNull();
    expect(duel.querySelector('[data-state="leading"]')).not.toBeNull();
    expect(duel.querySelector('[data-state="largest-loss"]')).not.toBeNull();
    expect(duel).toHaveTextContent('Pages.Event.Splits.LegendFastestLegTime');
    expect(duel).toHaveTextContent('Pages.Event.Splits.Duel.LargestLoss');
    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Pages.Event.Splits.Duel.Search' }),
      { target: { value: 'nobody' } }
    );
    expect(
      screen.getByText('Pages.Event.Splits.Duel.NoMatches')
    ).toBeInTheDocument();
  });

  it('offers only runners with recorded splits', () => {
    render(
      <SplitDuel
        competitors={[...field.slice(0, 2), runner('9', [], { time: 600 })]}
        classId={1}
        active
      />
    );
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.queryByText(/Runner9/)).toBeNull();
  });

  it('shows the no-data alert when nobody has splits', () => {
    const withoutSplits = [
      runner('1', [], { time: 600 }),
      runner('2', [], { time: 620 }),
    ];
    render(<SplitDuel competitors={withoutSplits} classId={1} active />);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Alert.EventDataNotAvailableTitle'
    );
  });
});

describe('ClassSelect', () => {
  it('opens the category sheet, resizes it and selects a class', () => {
    const onChange = vi.fn();
    const classes = [
      { id: 1, name: 'H21', length: 3200, climb: 80 },
      { id: 2, name: 'D21' },
    ];
    render(
      <ClassSelect
        classes={classes}
        selectedClass={1}
        onClassChange={onChange}
        currentClass={classes[0]!}
      />
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.ClassSelect.AllCategories',
      })
    );
    const dialog = screen.getByRole('dialog');
    const handle = within(dialog).getByRole('separator', {
      name: 'Pages.Event.ClassSelect.ResizePanel',
    });
    const pointer = { pointerId: 1, clientY: 500 };
    handle.setPointerCapture = vi.fn();
    handle.hasPointerCapture = vi.fn(() => true);
    handle.releasePointerCapture = vi.fn();
    fireEvent.pointerDown(handle, pointer);
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 400 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 400 });
    expect(within(dialog).getByText('3.2km')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /D21/ }));
    expect(onChange).toHaveBeenCalledWith(2);

    // Dragging far below the minimum dismisses the sheet.
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.ClassSelect.AllCategories',
      })
    );
    const again = screen.getByRole('separator', {
      name: 'Pages.Event.ClassSelect.ResizePanel',
    });
    again.setPointerCapture = vi.fn();
    again.hasPointerCapture = vi.fn(() => true);
    again.releasePointerCapture = vi.fn();
    fireEvent.pointerDown(again, { pointerId: 2, clientY: 0 });
    fireEvent.pointerMove(again, { pointerId: 2, clientY: 5000 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('EventSplitsView and ClassIndividualSplit', () => {
  const baseEvent = {
    id: 'evt',
    name: 'Sprint',
    relay: false,
    classes: [{ id: 1, name: 'H21', length: 3200, climb: 80 }],
  } as unknown as Event;

  beforeEach(() => {
    window.history.replaceState(null, '', '/events/evt/splits?class=H21');
    mocks.navigate.mockReset();
    mocks.search = {};
    mocks.results = {
      SplitPublicationStatus: {
        data: {
          splitPublicationStatus: {
            eventId: 'evt',
            classId: 1,
            mode: 'UNRESTRICTED',
            isPublished: true,
            isAccessible: true,
            publishAt: null,
            reason: 'PUBLISHED',
          },
        },
      },
      SplitCompetitorsByClassUpdated: {
        loading: false,
        data: { splitCompetitorsByClassUpdated: field },
      },
    };
  });

  it('renders the split tabs, categories and switches views', () => {
    render(<EventSplitsView t={t} event={baseEvent} />);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('3.2 km')).toBeInTheDocument();
    fireEvent.mouseDown(
      screen.getByRole('tab', { name: /Splits\.Duel\.Title/ })
    );
    fireEvent.mouseDown(
      screen.getByRole('tab', { name: /Pages.Event.Splits.Chart/ })
    );
    expect(screen.getByTestId('line-chart')).toBeInTheDocument();
    const chips = screen.getByRole('group', {
      name: 'Pages.Event.ClassSelect.Categories',
    });
    fireEvent.click(within(chips).getByRole('button', { name: 'H21' }));
  });

  it('opens the cross-class view from the URL, without the category switcher', () => {
    mocks.search = { splitView: 'cross-class' };
    mocks.results.CrossClassDuelCandidates = {
      data: { crossClassDuelCandidates: { classes: [], competitors: [] } },
    };
    render(<EventSplitsView t={t} event={baseEvent} />);
    expect(
      screen.getByText('Pages.Event.Splits.CrossClass.NoData')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('group', {
        name: 'Pages.Event.ClassSelect.Categories',
      })
    ).toBeNull();
    expect(screen.queryByText('3.2 km')).toBeNull();
    fireEvent.mouseDown(
      screen.getByRole('tab', { name: /Pages.Event.Splits.Chart/ })
    );
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({ search: { class: 'H21' } })
    );
  });

  it('explains scheduled, last-start and disabled publication', () => {
    const status = (overrides: Record<string, unknown>) => {
      mocks.results.SplitPublicationStatus = {
        data: {
          splitPublicationStatus: {
            eventId: 'evt',
            classId: 1,
            mode: 'SCHEDULED',
            isPublished: false,
            isAccessible: false,
            publishAt: new Date(Date.now() + 60_000).toISOString(),
            reason: 'WAITING_FOR_SCHEDULED',
            ...overrides,
          },
        },
      };
    };
    status({});
    const onChange = vi.fn();
    const view = render(
      <ClassIndividualSplit
        t={t}
        event={{ id: 'evt', name: 'x', classes: [{ id: 1, name: 'H21' }] }}
        selectedClass={1}
        onClassChange={onChange}
      />
    );
    expect(screen.getByText('countdown')).toBeInTheDocument();
    status({
      reason: 'WAITING_FOR_LAST_START',
      mode: 'LAST_START',
      publishAt: null,
    });
    view.rerender(
      <ClassIndividualSplit
        t={t}
        event={{ id: 'evt', name: 'x', classes: [{ id: 1, name: 'H21' }] }}
        selectedClass={1}
        onClassChange={onChange}
      />
    );
    status({ reason: 'DISABLED', mode: 'DISABLED', publishAt: null });
    view.rerender(
      <ClassIndividualSplit
        t={t}
        event={{ id: 'evt', name: 'x', classes: [{ id: 1, name: 'H21' }] }}
        selectedClass={1}
        onClassChange={onChange}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Splits.Publication.DisabledTitle'
    );
    view.rerender(
      <ClassIndividualSplit
        t={t}
        event={{ id: 'evt', name: 'x', classes: [{ id: 1, name: 'H21' }] }}
        selectedClass={null}
        onClassChange={onChange}
      />
    );
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it('handles missing classes and relay events', () => {
    const view = render(
      <EventSplitsView t={t} event={{ ...baseEvent, classes: [] }} />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Alert.EventDataNotAvailableTitle'
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Alert.EventDataNotAvailableMessage'
    );
    view.rerender(
      <EventSplitsView t={t} event={{ ...baseEvent, relay: true } as Event} />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Pages.Event.Splits.RelayComingSoon'
    );
  });
});
