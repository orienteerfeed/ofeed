import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '../utils/translate';

const state = vi.hoisted(() => ({
  userId: 7,
  admin: false,
  permissions: [] as string[],
  roles: [] as string[],
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en' } }),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: state.userId },
    isAuthenticated: true,
    isAdmin: () => state.admin,
  }),
}));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({ event: { name: 'Test Race', createdById: 1 } }),
}));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: () => ({
    roles: state.roles,
    can: (permission: string) => state.permissions.includes(permission),
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    children,
    'aria-current': current,
  }: {
    to: string;
    params: { eventId: string };
    'aria-current'?: 'page';
    children: React.ReactNode;
  }) => (
    <a href={to.replace('$eventId', params.eventId)} aria-current={current}>
      {children}
    </a>
  ),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

import { EventManageLayout } from '@/templates/EventManageLayout';

const sections = () => {
  render(
    <EventManageLayout eventId="race" active="reports">
      content
    </EventManageLayout>
  );
  const nav = screen.getByRole('navigation', { name: 'Organizer sections' });
  return [...nav.querySelectorAll('a')].map(link => link.textContent);
};

describe('EventManageLayout', () => {
  beforeEach(() => {
    state.userId = 7;
    state.admin = false;
    state.permissions = [];
    state.roles = [];
  });

  it('shows staff only what their permissions open', () => {
    state.permissions = ['reports.print', 'timing.readout'];
    const shown = sections();
    expect(shown).toContain('Readout');
    expect(shown).not.toContain('Entries');
    expect(shown).not.toContain('Insights');
    expect(shown).not.toContain('Event settings');
    expect(shown).not.toContain('Start lists');
    expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('gives the historical creator nothing without a current role', () => {
    state.userId = 1;
    expect(sections()).not.toContain('Event settings');
  });

  it('shows everything to the current OWNER member', () => {
    state.roles = ['OWNER'];
    expect(sections()).toEqual(
      expect.arrayContaining([
        'Dashboard',
        'Entries',
        'Start lists',
        'Reports',
        'Insights',
        'Payments',
        'Timing-card check',
        'Entries over time',
        'Event settings',
      ])
    );
  });
});
