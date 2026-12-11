import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { getNotificationSettings } from '@/lib/notificationSettings';
import { NotificationControlPanel } from '@/pages/Event/NotificationControlPanel';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('NotificationControlPanel', () => {
  it('renders labelled sound and notification toggles (on by default)', () => {
    render(<NotificationControlPanel />);
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Notifications.Sound' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Notifications.Push' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles and persists both settings', () => {
    render(<NotificationControlPanel />);
    const sound = screen.getByRole('button', {
      name: 'Pages.Event.Notifications.Sound',
    });
    const push = screen.getByRole('button', {
      name: 'Pages.Event.Notifications.Push',
    });

    fireEvent.click(sound);
    fireEvent.click(push);
    expect(sound).toHaveAttribute('aria-pressed', 'false');
    expect(push).toHaveAttribute('aria-pressed', 'false');
    expect(getNotificationSettings().general).toEqual({
      sound: false,
      push: false,
    });

    fireEvent.click(sound);
    expect(sound).toHaveAttribute('aria-pressed', 'true');
    expect(getNotificationSettings().general.sound).toBe(true);
  });

  it('restores stored settings', () => {
    localStorage.setItem(
      'notifications',
      JSON.stringify({ general: { sound: false, push: true } })
    );
    render(<NotificationControlPanel />);
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Notifications.Sound' })
    ).toHaveAttribute('aria-pressed', 'false');
  });
});
