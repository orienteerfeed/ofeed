import type { EventEntryTimeline } from '@repo/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en/translation.json';

const query = vi.hoisted(() => ({
  data: undefined as { eventEntryTimeline: EventEntryTimeline } | undefined,
  previousData: undefined as
    { eventEntryTimeline: EventEntryTimeline } | undefined,
  loading: false,
  error: undefined as Error | undefined,
  refetch: vi.fn().mockResolvedValue({}),
}));
vi.mock('@/pages/Event/Insights/useEntryTimeline', () => ({
  useEntryTimeline: () => query,
}));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({
    event: { name: 'Test Race', timezone: 'Europe/Prague' },
    loading: false,
  }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key
        .split('.')
        .reduce(
          (value: unknown, part) => (value as Record<string, unknown>)?.[part],
          en
        ) ?? key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ eventId: 'race' }),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/molecules', () => ({
  BackLink: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
const toastMock = vi.hoisted(() => vi.fn());
vi.mock('@/utils', () => ({ toast: toastMock }));

import { EventEntryInsightPage } from '@/pages/Event/Insights/EventEntryInsightPage';

const entries = en.Pages.Insights.Entries;
const timeline: EventEntryTimeline = {
  timezone: 'Europe/Prague',
  entriesOpenOn: '2026-03-01',
  entriesCloseOn: '2026-03-05',
  eventOn: '2026-03-08',
  days: [
    {
      date: '2026-03-02',
      classId: 1,
      className: 'D21',
      entries: 3,
      lateEntries: 0,
    },
    {
      date: '2026-03-06',
      classId: 1,
      className: 'D21',
      entries: 1,
      lateEntries: 1,
    },
  ],
};

describe('EventEntryInsightPage', () => {
  beforeEach(() => {
    query.data = undefined;
    query.previousData = undefined;
    query.loading = false;
    query.error = undefined;
  });

  it('shows a loading state without zeros', () => {
    query.loading = true;
    render(<EventEntryInsightPage />);
    expect(screen.getByRole('status')).toHaveTextContent(entries.Loading);
    expect(screen.queryByText(entries.Total)).not.toBeInTheDocument();
  });

  it('shows an error instead of an empty chart when loading fails', () => {
    query.error = new Error('boom');
    render(<EventEntryInsightPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(entries.Error);
    expect(screen.queryByText(entries.Total)).not.toBeInTheDocument();
  });

  it('shows an empty state when there are no entries', () => {
    query.data = { eventEntryTimeline: { ...timeline, days: [] } };
    render(<EventEntryInsightPage />);
    expect(screen.getByText(entries.Empty)).toBeInTheDocument();
  });

  it('shows the summary and the daily table', () => {
    query.data = { eventEntryTimeline: timeline };
    render(<EventEntryInsightPage />);
    const tile = (label: string) =>
      screen.getByText(label, { selector: 'dt' }).nextElementSibling;
    expect(tile(entries.Total)).toHaveTextContent('4');
    expect(tile(entries.LateEntries)).toHaveTextContent('1');
    expect(tile(entries.FinalDaysShare)).toHaveTextContent('0%');
    expect(screen.getByRole('option', { name: 'D21' })).toBeInTheDocument();
    expect(
      screen
        .getByRole('table', { name: entries.Table })
        .querySelectorAll('tbody tr')
    ).toHaveLength(2);
  });

  it('filters by class, refreshes and exports the timeline as CSV', () => {
    query.data = { eventEntryTimeline: timeline };
    const createObjectURL = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(<EventEntryInsightPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: entries.Title })
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(entries.Class), {
      target: { value: '1' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: en.Pages.Insights.Refresh })
    );
    expect(query.refetch).toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: en.Pages.Insights.Export })
    );
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it('prints the report and reports a blocked popup', async () => {
    query.data = { eventEntryTimeline: timeline };
    const write = vi.fn();
    const print = vi.fn();
    const open = vi.spyOn(window, 'open').mockReturnValueOnce({
      opener: {},
      document: { write, close: vi.fn(), images: [] },
      focus: vi.fn(),
      print,
    } as unknown as Window);
    render(<EventEntryInsightPage />);
    const printButton = screen.getByRole('button', {
      name: en.Pages.Insights.Print,
    });
    fireEvent.click(printButton);
    expect(write).toHaveBeenCalledWith(expect.stringContaining('<html'));
    await vi.waitFor(() => expect(print).toHaveBeenCalled());
    open.mockReturnValueOnce(null);
    fireEvent.click(printButton);
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
    open.mockRestore();
  });

  it('keeps stale data visible with a retry when refreshing fails', () => {
    query.data = { eventEntryTimeline: timeline };
    query.error = new Error('offline');
    render(<EventEntryInsightPage />);
    expect(screen.getByRole('alert')).toHaveTextContent(entries.Stale);
    fireEvent.click(
      screen.getByRole('button', { name: en.Pages.Insights.Retry })
    );
    expect(query.refetch).toHaveBeenCalled();
  });
});
