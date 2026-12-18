import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EventDateBlock } from '../../../src/pages/Home/EventListParts';
import { getEventStartTime } from '../../../src/pages/Home/eventListUtils';
import type { HomeEventListItem } from '../../../src/pages/Home/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'cs' } }),
}));

const event: HomeEventListItem = {
  id: 'event-1',
  slug: 'event-1',
  name: 'Test event',
  date: '15. 11. 2026',
  dateValue: '2026-11-15T00:00:00.000Z',
  discipline: 'MIDDLE',
  sport: { id: 1, name: 'Orienteering' },
  relay: false,
  status: 'DONE',
  entriesConfigured: false,
  entriesStatus: 'CLOSED',
};

describe('getEventStartTime', () => {
  it('drops zero seconds', () => {
    expect(getEventStartTime({ ...event, zeroTime: '10:15:00' })).toBe('10:15');
  });

  it('keeps non-zero seconds', () => {
    expect(getEventStartTime({ ...event, zeroTime: '10:15:30' })).toBe(
      '10:15:30'
    );
  });

  it('is empty without a start time', () => {
    expect(getEventStartTime(event)).toBe('');
  });
});

describe('EventDateBlock', () => {
  it('shows the start time under the month caption', () => {
    render(
      <EventDateBlock
        event={{ ...event, zeroTime: '09:30:00' }}
        variant="month"
      />
    );
    expect(screen.getByText('15')).toBeInTheDocument();
    expect(screen.getByText('09:30')).toBeInTheDocument();
  });

  it('omits the time row without a start time', () => {
    const { container } = render(<EventDateBlock event={event} />);
    expect(container.querySelectorAll('time > span')).toHaveLength(2);
  });
});
