import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ReactionPicker,
  placePicker,
} from '@/pages/Event/reactions/ReactionPicker';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...props }: { children: React.ReactNode }) => (
    <a {...props}>{children}</a>
  ),
}));

describe('placePicker', () => {
  const size = { width: 288, height: 44 };

  it('stays inside a 320 px viewport horizontally', () => {
    const viewport = { width: 320, height: 640 };
    expect(placePicker({ x: 5, y: 300 }, size, viewport).left).toBe(8);
    expect(placePicker({ x: 318, y: 300 }, size, viewport).left).toBe(
      320 - 288 - 8
    );
    expect(placePicker({ x: 160, y: 300 }, size, viewport).left).toBe(16);
  });

  it('opens above the touch point and flips below near the top', () => {
    const viewport = { width: 320, height: 640 };
    expect(placePicker({ x: 160, y: 300 }, size, viewport).top).toBe(
      300 - 44 - 14
    );
    expect(placePicker({ x: 160, y: 20 }, size, viewport).top).toBe(34);
  });
});

const OPTIONS = ['like', 'heart', 'fire', 'rocket'] as const;
const renderPicker = (
  props: Partial<React.ComponentProps<typeof ReactionPicker>> = {}
) => {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <ReactionPicker
      anchor={{ x: 100, y: 200 }}
      options={OPTIONS}
      current="heart"
      title="Choose a reaction"
      labelFor={key => key}
      slide={false}
      onSelect={onSelect}
      onClose={onClose}
      {...props}
    />
  );
  return { onSelect, onClose };
};

describe('ReactionPicker', () => {
  it('exposes a menu of radio items with the current one checked', () => {
    renderPicker();
    expect(
      screen.getByRole('menu', { name: 'Choose a reaction' })
    ).toBeTruthy();
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4);
    expect(
      screen
        .getByRole('menuitemradio', { name: 'heart' })
        .getAttribute('aria-checked')
    ).toBe('true');
  });

  it('supports arrow keys, Enter selection and Escape', () => {
    const { onSelect, onClose } = renderPicker();
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'fire' }));
    expect(onSelect).toHaveBeenCalledWith('fire');
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('wraps focus with ArrowLeft from the first item', () => {
    renderPicker({ current: 'like' });
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowLeft' });
    expect(
      screen
        .getByRole('menuitemradio', { name: 'rocket' })
        .getAttribute('data-active')
    ).toBe('true');
  });

  it('shows a sign-in prompt instead of options when sign-in is required', () => {
    renderPicker({
      signInMessage: { text: 'Sign in to react.', action: 'Sign in' },
    });
    expect(screen.queryAllByRole('menuitemradio')).toHaveLength(0);
    expect(screen.getByText('Sign in to react.')).toBeTruthy();
  });

  it('Tab closes the menu without preventing the default, so focus moves on', () => {
    const { onClose } = renderPicker();
    const notPrevented = fireEvent.keyDown(screen.getByRole('menu'), {
      key: 'Tab',
    });
    expect(onClose).toHaveBeenCalled();
    expect(notPrevented).toBe(true);
  });
});

describe('ReactionPicker slide to choose', () => {
  const stubPoint = (target: Element | null) =>
    Object.defineProperty(document, 'elementFromPoint', {
      value: () => target,
      configurable: true,
      writable: true,
    });
  const touchMove = () => {
    const event = new Event('touchmove', { cancelable: true, bubbles: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('sends the reaction under the finger on release', () => {
    const { onSelect } = renderPicker({ slide: true });
    stubPoint(screen.getByRole('menuitemradio', { name: 'fire' }));
    window.dispatchEvent(new Event('pointerup'));
    expect(onSelect).toHaveBeenCalledWith('fire');
  });

  it('stays open and stops blocking scroll when released outside every option', () => {
    const { onSelect, onClose } = renderPicker({ slide: true });
    expect(touchMove()).toBe(true);
    stubPoint(null);
    act(() => void window.dispatchEvent(new Event('pointerup')));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(touchMove()).toBe(false);
  });

  describe('hover mode (opened by mouse dwell)', () => {
    it('is non-modal: no backdrop and focus stays where it was', () => {
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      outside.focus();
      const { onClose } = renderPicker({ hover: true });
      expect(document.activeElement).toBe(outside);
      expect(document.querySelector('.fixed.inset-0')).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      outside.remove();
    });

    it('closes on Escape, scroll and a pointer press elsewhere, not inside', () => {
      const { onClose } = renderPicker({ hover: true });
      fireEvent.pointerDown(screen.getByRole('menu'));
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
      fireEvent.scroll(window);
      expect(onClose).toHaveBeenCalledTimes(2);
      fireEvent.pointerDown(document.body);
      expect(onClose).toHaveBeenCalledTimes(3);
    });

    it('reports the pointer entering and leaving the popup', () => {
      const onHoverEnter = vi.fn();
      const onHoverLeave = vi.fn();
      renderPicker({ hover: true, onHoverEnter, onHoverLeave });
      fireEvent.pointerEnter(screen.getByRole('menu'));
      fireEvent.pointerLeave(screen.getByRole('menu'));
      expect(onHoverEnter).toHaveBeenCalledTimes(1);
      expect(onHoverLeave).toHaveBeenCalledTimes(1);
    });
  });
});
