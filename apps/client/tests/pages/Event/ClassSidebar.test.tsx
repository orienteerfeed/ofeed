import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClassSidebar } from '@/pages/Event/ClassSelect';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const classes = [
  { id: 1, name: 'D12C' },
  { id: 2, name: 'H75C' },
];

const mockDesktop = (matches: boolean) => {
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    matches,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
};

describe('ClassSidebar', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps its height to the window space below its top edge on desktop', () => {
    mockDesktop(true);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 400,
    } as DOMRect);
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 900,
    });

    render(
      <ClassSidebar
        classes={classes}
        selectedClass={2}
        onClassChange={vi.fn()}
      />
    );

    // 900 px window − 400 px top edge − 24 px bottom gap.
    expect(
      screen.getByRole('navigation', {
        name: 'Pages.Event.ClassSelect.Categories',
      })
    ).toHaveStyle({ maxHeight: '476px' });
  });

  it('leaves the height alone below the desktop breakpoint', () => {
    mockDesktop(false);

    render(
      <ClassSidebar
        classes={classes}
        selectedClass={1}
        onClassChange={vi.fn()}
      />
    );

    expect(
      screen.getByRole('navigation', {
        name: 'Pages.Event.ClassSelect.Categories',
      }).style.maxHeight
    ).toBe('');
  });
});
