import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReactionSummary } from '@/pages/Event/reactions/ReactionSummary';
import type { ReactionsContextValue } from '@/pages/Event/reactions/ReactionsProvider';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count !== undefined ? `${key}:${options.count}` : key,
  }),
}));

let context: ReactionsContextValue;
vi.mock('@/pages/Event/reactions/ReactionsProvider', () => ({
  useReactions: () => context,
}));

const make = (
  summary: Partial<ReturnType<ReactionsContextValue['summaryFor']>>,
  enabled = true,
  canReact = enabled
) => {
  const openFromElement = vi.fn();
  context = {
    enabled,
    canReact,
    summaryFor: () => ({
      total: 0,
      top: [],
      breakdown: [],
      mine: null,
      highlighted: false,
      ...summary,
    }),
    rowProps: vi.fn() as never,
    nameProps: vi.fn() as never,
    openFromElement,
  };
  return openFromElement;
};

const BREAKDOWN = [
  { reaction: 'fire', count: 4 },
  { reaction: 'like', count: 2 },
  { reaction: 'heart', count: 1 },
] as const;

describe('ReactionSummary', () => {
  it('renders nothing when reactions are disabled', () => {
    make({}, false);
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(container.innerHTML).toBe('');
  });

  it('shows up to three overlapping 14 px emoji and the total, bold only for the viewer’s own reaction', () => {
    make({
      total: 7,
      top: ['fire', 'like', 'heart'],
      breakdown: [...BREAKDOWN],
      mine: 'fire',
    });
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    const images = [...container.querySelectorAll('img')];
    expect(images).toHaveLength(3);
    for (const image of images) expect(image.getAttribute('width')).toBe('14');
    expect(screen.getByText('7').className).toContain('font-bold');
  });

  it('does not bold the count without an own reaction', () => {
    make({ total: 2, top: ['like'], mine: null });
    render(<ReactionSummary competitorId={1} classId={2} />);
    expect(screen.getByText('2').className).not.toContain('font-bold');
  });

  it('opens a read-only list of every received reaction with its count, most frequent first', async () => {
    const open = make({
      total: 7,
      top: ['fire', 'like', 'heart'],
      breakdown: [...BREAKDOWN],
      mine: 'like',
    });
    render(<ReactionSummary competitorId={5} classId={9} />);
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Results.Reactions.SummaryAria:7',
      })
    );
    const dialog = await screen.findByRole('dialog');
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows.map(row => row.textContent)).toEqual([
      'Pages.Event.Results.Reactions.Names.fire4',
      'Pages.Event.Results.Reactions.Names.like2',
      'Pages.Event.Results.Reactions.Names.heart1',
    ]);
    // The viewer's own reaction is emphasised; the popup never opens the picker.
    expect(rows[1]?.className).toContain('font-semibold');
    expect(rows[0]?.className).not.toContain('font-semibold');
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the breakdown reachable after the reaction window closed', async () => {
    make(
      { total: 3, top: ['like'], breakdown: [{ reaction: 'like', count: 3 }] },
      true,
      false
    );
    render(<ReactionSummary competitorId={1} classId={2} />);
    expect(
      screen.queryByLabelText('Pages.Event.Results.Reactions.React')
    ).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Results.Reactions.SummaryAria:3',
      })
    );
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('keeps pointer events inside the popup from reaching the row handlers', async () => {
    make({
      total: 3,
      top: ['like'],
      breakdown: [{ reaction: 'like', count: 3 }],
    });
    const onRowPointerDown = vi.fn();
    const onRowPointerMove = vi.fn();
    render(
      <div onPointerDown={onRowPointerDown} onPointerMove={onRowPointerMove}>
        <ReactionSummary competitorId={1} classId={2} />
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: /SummaryAria/ }));
    const dialog = await screen.findByRole('dialog');
    onRowPointerDown.mockClear();
    fireEvent.pointerDown(dialog);
    fireEvent.pointerMove(dialog);
    expect(onRowPointerDown).not.toHaveBeenCalled();
    expect(onRowPointerMove).not.toHaveBeenCalled();
  });

  it('opens the picker only from the separate keyboard button, which is icon-only', () => {
    const open = make({
      total: 2,
      top: ['like'],
      breakdown: [{ reaction: 'like', count: 2 }],
    });
    const { container } = render(
      <ReactionSummary competitorId={5} classId={9} />
    );
    const opener = screen.getByLabelText('Pages.Event.Results.Reactions.React');
    expect(opener.className).toContain('sr-only');
    expect(opener.className).toContain('focus-visible:not-sr-only');
    expect(opener.textContent).toBe('');
    expect(opener.querySelector('svg')).not.toBeNull();
    fireEvent.click(opener);
    expect(open).toHaveBeenCalledWith(5, 9, expect.any(HTMLElement));
    expect(container.textContent).toBe('2');
  });

  it('shows nothing but the keyboard button for rows without reactions, and no text', () => {
    make({});
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(screen.queryByRole('button', { name: /SummaryAria/ })).toBeNull();
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.textContent).toBe('');
    expect(
      screen.getByLabelText('Pages.Event.Results.Reactions.React')
    ).toBeTruthy();
  });

  it('lets the caller pick the breakpoint where this copy is shown', () => {
    make({
      total: 1,
      top: ['like'],
      breakdown: [{ reaction: 'like', count: 1 }],
    });
    const { container } = render(
      <ReactionSummary
        competitorId={1}
        classId={2}
        className="hidden lg:inline-flex"
      />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain('lg:inline-flex');
    expect(wrapper.className).not.toMatch(/(^|\s)inline-flex(\s|$)/);
  });

  it('shows nothing after the window closed when there are no reactions', () => {
    make({}, true, false);
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(container.innerHTML).toBe('');
  });
});
