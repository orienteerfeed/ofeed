import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ClassChips } from '@/pages/Event/ClassSelect';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const classes = [
  { id: 1, name: 'D12C' },
  { id: 2, name: 'H18C' },
];

const renderStrip = () => {
  const onClassChange = vi.fn();
  render(
    <ClassChips
      classes={classes}
      selectedClass={1}
      onClassChange={onClassChange}
    />
  );
  const strip = screen.getByRole('group', {
    name: 'Pages.Event.ClassSelect.Categories',
  });
  Object.defineProperty(strip, 'scrollWidth', { value: 1000 });
  Object.defineProperty(strip, 'clientWidth', { value: 400 });
  return { strip, onClassChange };
};

describe('ClassChips', () => {
  beforeAll(() => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  });

  it('scrolls sideways with the vertical mouse wheel', () => {
    const { strip } = renderStrip();

    fireEvent.wheel(strip, { deltaY: 120 });

    expect(strip.scrollLeft).toBe(120);
  });

  it('scrolls by mouse drag without selecting the class under the cursor', () => {
    const { strip, onClassChange } = renderStrip();
    const chip = screen.getByRole('button', { name: 'H18C' });

    fireEvent.pointerDown(strip, {
      pointerType: 'mouse',
      button: 0,
      clientX: 300,
    });
    fireEvent.pointerMove(strip, { pointerType: 'mouse', clientX: 220 });
    fireEvent.pointerUp(strip, { pointerType: 'mouse', clientX: 220 });
    fireEvent.click(chip);

    expect(strip.scrollLeft).toBe(80);
    expect(onClassChange).not.toHaveBeenCalled();
  });

  it('still selects a class on a plain click', () => {
    const { onClassChange } = renderStrip();

    fireEvent.click(screen.getByRole('button', { name: 'H18C' }));

    expect(onClassChange).toHaveBeenCalledWith(2);
  });
});
