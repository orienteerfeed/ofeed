import { fireEvent, render, screen } from '@testing-library/react';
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

describe('ReactionSummary', () => {
  it('renders nothing when reactions are disabled', () => {
    make({}, false);
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(container.innerHTML).toBe('');
  });

  it('shows up to three emoji and the total, bold only for the viewer’s own reaction', () => {
    make({ total: 7, top: ['fire', 'like', 'heart'], mine: 'fire' });
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(container.querySelectorAll('img')).toHaveLength(3);
    const count = screen.getByText('7');
    expect(count.className).toContain('font-bold');
  });

  it('does not bold the count without an own reaction', () => {
    make({ total: 2, top: ['like'], mine: null });
    render(<ReactionSummary competitorId={1} classId={2} />);
    expect(screen.getByText('2').className).not.toContain('font-bold');
  });

  it('opens the picker from the summary button', () => {
    const open = make({ total: 1, top: ['like'] });
    render(<ReactionSummary competitorId={5} classId={9} />);
    fireEvent.click(screen.getByRole('button'));
    expect(open).toHaveBeenCalledWith(5, 9, expect.any(HTMLElement));
  });

  it('shows no visible text for rows without reactions, only a keyboard-reachable icon button', () => {
    make({});
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    const button = screen.getByRole('button');
    // Screen-reader only until keyboard focus; never any visible word.
    expect(button.className).toContain('sr-only');
    expect(button.className).toContain('focus-visible:not-sr-only');
    expect(button.getAttribute('aria-label')).toBeTruthy();
    expect(button.textContent).toBe('');
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('shows up to three overlapping 14 px emoji at every width', () => {
    make({ total: 4, top: ['fire', 'like', 'heart'] });
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    const images = [...container.querySelectorAll('img')];
    expect(images).toHaveLength(3);
    for (const image of images) {
      expect(image.getAttribute('width')).toBe('14');
      expect(image.className).not.toContain('hidden');
    }
  });

  it('lets the caller pick the breakpoint where this copy is shown', () => {
    make({ total: 1, top: ['like'] });
    render(
      <ReactionSummary
        competitorId={1}
        classId={2}
        className="hidden lg:inline-flex"
      />
    );
    const button = screen.getByRole('button', { hidden: true });
    expect(button.className).toContain('lg:inline-flex');
    expect(button.className).not.toMatch(/(^|\s)inline-flex(\s|$)/);
  });

  it('adds no text such as "React" to the page', () => {
    make({ total: 2, top: ['like'] });
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(container.textContent).toBe('2');
  });

  it('keeps counts visible but read-only after the reaction window closed', () => {
    make({ total: 3, top: ['like'], mine: 'like' }, true, false);
    render(<ReactionSummary competitorId={1} classId={2} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('shows nothing after the window closed when there are no reactions', () => {
    make({}, true, false);
    const { container } = render(
      <ReactionSummary competitorId={1} classId={2} />
    );
    expect(container.innerHTML).toBe('');
  });
});
