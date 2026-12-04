import { describe, expect, it } from 'vitest';
import {
  appendUniqueEvents,
  canEnterEvent,
  filterEventsInBounds,
  getEventDateParts,
  getEventLocationLabel,
  groupEventsByMonth,
  isEventListViewMode,
  mapFilterToGraphQL,
  mergeUniqueEvents,
  resolveInitialViewMode,
  splitLiveEvents,
  VIEW_MODE_KEY,
} from '../../../src/pages/Home/eventListUtils';
import type { HomeEventListItem } from '../../../src/pages/Home/types';

const event = (overrides: Partial<HomeEventListItem>): HomeEventListItem => ({
  discipline: 'SPRINT',
  entriesConfigured: true,
  entriesStatus: 'OPEN',
  id: 'event-1',
  name: 'City Sprint',
  date: '1. 5. 2026',
  relay: false,
  slug: 'city-sprint',
  sport: { id: 1, name: 'Orienteering' },
  status: 'UPCOMING',
  ...overrides,
});

describe('eventListUtils', () => {
  it('maps home filters to GraphQL filters', () => {
    expect(mapFilterToGraphQL('ongoing')).toBe('TODAY');
    expect(mapFilterToGraphQL('upcoming')).toBe('UPCOMING');
    expect(mapFilterToGraphQL('recent')).toBe('RECENT');
    expect(mapFilterToGraphQL('all')).toBeNull();
  });

  it('keeps first event occurrence when merging duplicate event lists', () => {
    const first = event({ id: '1', name: 'First' });
    const duplicate = event({ id: '1', name: 'Duplicate' });
    const second = event({ id: '2', name: 'Second' });

    expect(mergeUniqueEvents([first, duplicate, second])).toEqual([
      first,
      second,
    ]);
  });

  it('appends only events that are not already loaded', () => {
    const first = event({ id: '1', name: 'First' });
    const duplicate = event({ id: '1', name: 'Duplicate' });
    const second = event({ id: '2', name: 'Second' });

    expect(appendUniqueEvents([first], [duplicate, second])).toEqual([
      first,
      second,
    ]);
  });

  it('formats shared location and status display values', () => {
    expect(
      getEventLocationLabel(
        event({
          country: { countryCode: 'CZ', countryName: 'Czechia' },
          location: 'Prague',
        })
      )
    ).toBe('Prague, Czechia');
    expect(getEventLocationLabel(event({}))).toBe('—');
  });

  it('splits event dates into day, weekday and month parts', () => {
    const parts = getEventDateParts(
      event({ dateValue: '2026-12-07T00:00:00.000Z' }),
      'cs'
    );
    expect(parts).toMatchObject({
      day: '07',
      month: 'prosinec',
      monthYear: 'prosinec 2026',
      monthKey: '2026-12',
    });
    expect(parts?.weekday.toLowerCase()).toBe('po');
    expect(getEventDateParts(event({}), 'cs')).toBeNull();
    expect(getEventDateParts(event({ dateValue: 'nope' }), 'cs')).toBeNull();
    expect(
      getEventDateParts(event({ dateValue: '2026-12-07T00:00:00.000Z' }), '')
        ?.day
    ).toBe('07');
  });

  it('groups consecutive events by month', () => {
    const groups = groupEventsByMonth(
      [
        event({ id: 'a', dateValue: '2026-12-07T00:00:00.000Z' }),
        event({ id: 'b', dateValue: '2026-12-21T00:00:00.000Z' }),
        event({ id: 'c', dateValue: '2027-01-09T00:00:00.000Z' }),
        event({ id: 'd' }),
      ],
      'en'
    );
    expect(groups.map(group => group.key)).toEqual([
      '2026-12',
      '2027-01',
      'unknown',
    ]);
    expect(groups[0]?.events.map(item => item.id)).toEqual(['a', 'b']);
    expect(groups[0]?.label).toBe('December 2026');
    expect(groups[2]?.label).toBe('');
  });

  it('puts LIVE events first and keeps the order of the rest', () => {
    const { live, other } = splitLiveEvents([
      event({ id: 'a' }),
      event({ id: 'b', status: 'LIVE' }),
      event({ id: 'c', status: 'DONE' }),
    ]);
    expect(live.map(item => item.id)).toEqual(['b']);
    expect(other.map(item => item.id)).toEqual(['a', 'c']);
  });

  it('allows entering only open, configured, individual events', () => {
    expect(canEnterEvent(event({}))).toBe(true);
    expect(canEnterEvent(event({ relay: true }))).toBe(false);
    expect(canEnterEvent(event({ entriesStatus: 'CLOSED' }))).toBe(false);
    expect(canEnterEvent(event({ entriesConfigured: false }))).toBe(false);
  });

  it('filters events to map bounds', () => {
    const inside = event({ id: 'in', latitude: 50, longitude: 14 });
    const outside = event({ id: 'out', latitude: 40, longitude: 14 });
    const noCoordinates = event({ id: 'none' });
    const all = [inside, outside, noCoordinates];
    expect(filterEventsInBounds(all, null)).toEqual(all);
    expect(
      filterEventsInBounds(all, { south: 49, west: 13, north: 51, east: 15 })
    ).toEqual([inside]);
  });

  it('resolves the stored view mode', () => {
    expect(isEventListViewMode('map')).toBe(true);
    expect(isEventListViewMode('grid')).toBe(false);
    localStorage.setItem(VIEW_MODE_KEY, 'map');
    expect(resolveInitialViewMode(true)).toBe('map');
    expect(resolveInitialViewMode(false)).toBe('card');
    localStorage.setItem(VIEW_MODE_KEY, 'list');
    expect(resolveInitialViewMode(false)).toBe('list');
    localStorage.removeItem(VIEW_MODE_KEY);
    expect(resolveInitialViewMode(true)).toBe('card');
  });
});
