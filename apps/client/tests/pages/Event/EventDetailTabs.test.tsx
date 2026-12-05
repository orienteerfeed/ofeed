import { fireEvent, render, screen } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';

import { EventDetailTabs } from '@/pages/Event/EventDetailTabs';
import type { Event } from '@/types/event';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));
vi.mock('@/pages/Event/EventInfoView', () => ({
  EventInfoView: () => <div>info panel</div>,
}));
vi.mock('@/pages/Event/EventResultsView', () => ({
  EventResultsView: () => <div>results panel</div>,
}));
vi.mock('@/pages/Event/EventSplitsView', () => ({
  EventSplitsView: () => <div>splits panel</div>,
}));

const t = ((key: string) => key) as unknown as TFunction;
const event = { id: 'event-1' } as Event;

describe('EventDetailTabs', () => {
  it('renders translated tabs on every width', () => {
    render(<EventDetailTabs t={t} event={event} />);
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Pages.Event.Tabs.Info',
      'Pages.Event.Tabs.Results',
      'Pages.Event.Tabs.Splits',
    ]);
    expect(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.Info' })
    ).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('info panel')).toBeInTheDocument();
  });

  it('selects the requested tab and falls back to info', () => {
    const { rerender } = render(
      <EventDetailTabs t={t} event={event} defaultTab="splits" />
    );
    expect(screen.getByText('splits panel')).toBeInTheDocument();
    rerender(<EventDetailTabs t={t} event={event} defaultTab="unknown" />);
    expect(screen.getByText('info panel')).toBeInTheDocument();
  });

  it('writes the selected tab into the URL search', () => {
    window.history.replaceState(null, '', '/events/event-1?class=H21E');
    render(<EventDetailTabs t={t} event={event} />);
    fireEvent.mouseDown(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.Results' }),
      { button: 0 }
    );
    expect(navigate).toHaveBeenCalledWith({
      to: '/events/event-1',
      search: { class: 'H21E', tab: 'results' },
      replace: true,
    });
  });
});
