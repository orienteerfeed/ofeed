import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EventInfoView } from '@/pages/Event/EventInfoView';
import type { Event } from '@/types/event';
import { renderWithRouter } from '../../utils/router';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: string | { provider?: string }) =>
      typeof options === 'object' && options?.provider
        ? `${key}:${options.provider}`
        : key,
    i18n: { language: 'cs' },
  }),
}));
// SVGR components are a Vite plugin feature; Vitest resolves them to URLs.
vi.mock('@/assets/icons', () => ({
  EventorIcon: () => <svg data-testid="eventor-logo" />,
}));
vi.mock('@/pages/Event/Entries', () => ({
  EventEntriesView: () => <div>Entry form</div>,
}));

function buildEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 'event-1',
    name: 'Sprint',
    date: '2026-12-05T09:00:00.000Z',
    timezone: 'Europe/Prague',
    organizer: 'SK Brno',
    location: 'Brno',
    country: { countryCode: 'CZ', countryName: 'Czechia' },
    sportId: 1,
    sport: { id: 1, name: 'orienteering' },
    discipline: 'SPRINT',
    relay: false,
    ranking: false,
    published: true,
    status: 'ongoing',
    authorId: 1,
    user: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    classes: [
      { id: 2, name: 'H21E', length: 3200, climb: 40 },
      { id: 1, name: 'D21E' },
    ],
    statusSummary: {
      primary: 'LIVE',
      lifecycle: 'LIVE',
      results: 'LIVE',
      entries: 'OPEN',
      entriesConfigured: true,
    },
    ...overrides,
  } as Event;
}

describe('EventInfoView', () => {
  it('shows facts, sorted class links, cover and live status', async () => {
    await renderWithRouter(<EventInfoView event={buildEvent()} />, {
      initialPath: '/events/event-1',
    });
    expect(
      screen.getByRole('heading', {
        name: 'Pages.Event.Detail.EventInformation',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('5. 12. 2026')).toBeInTheDocument();
    expect(screen.getByText('SK Brno')).toBeInTheDocument();
    expect(screen.getByTestId('event-cover-generated')).toBeInTheDocument();

    const classLinks = screen
      .getAllByRole('link')
      .filter(link => link.getAttribute('href')?.includes('tab=results'));
    expect(classLinks.map(link => link.textContent)).toEqual([
      'D21E',
      'H21E · 3200 m · 40 m',
    ]);

    expect(
      screen.getAllByText('Pages.Event.Detail.Status.Primary.LIVE')
    ).not.toHaveLength(0);
    expect(
      screen.getByText('Pages.Event.Detail.Status.Results.LIVE')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Detail.Status.Entries.OPEN')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Detail.StatusText.Primary.LIVE')
    ).toBeInTheDocument();
    expect(screen.getByText('Entry form')).toBeInTheDocument();
  });

  it('links the ORIS event and official results', async () => {
    await renderWithRouter(
      <EventInfoView
        event={buildEvent({
          externalSource: 'ORIS',
          externalEventId: '9123',
          statusSummary: {
            primary: 'DONE',
            lifecycle: 'DONE',
            results: 'OFFICIAL',
            entries: 'CLOSED',
            entriesConfigured: true,
            officialResultsUrl: 'https://oris.example/results',
            officialResultsSource: 'ORIS',
          },
        })}
      />,
      { initialPath: '/events/event-1' }
    );
    const oris = screen.getByRole('link', {
      name: 'Pages.Event.Detail.OpenInExternalSystem:ORIS',
    });
    expect(oris).toHaveAttribute(
      'href',
      'https://oris.ceskyorientak.cz/Zavod?id=9123'
    );
    expect(oris).toHaveAttribute('rel', 'noopener noreferrer');
    expect(
      screen.getByRole('link', {
        name: /Pages.Event.Detail.OfficialResultsLink/,
      })
    ).toHaveAttribute('href', 'https://oris.example/results');
    expect(
      screen.getByText('Pages.Event.Detail.Status.Results.OFFICIAL')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Detail.Status.Entries.CLOSED')
    ).toBeInTheDocument();
  });

  it('covers Eventor, relay, ranking, unofficial and draft states', async () => {
    await renderWithRouter(
      <EventInfoView
        event={buildEvent({
          externalSource: 'EVENTOR',
          externalEventId: '77',
          relay: true,
          ranking: true,
          coefRanking: 1.08,
          published: false,
          user: { id: 1, firstname: 'Jan', lastname: 'Novák' } as Event['user'],
          statusSummary: {
            primary: 'UPCOMING',
            lifecycle: 'UPCOMING',
            results: 'UNOFFICIAL',
            entries: 'CLOSED',
            entriesConfigured: false,
          },
        })}
      />,
      { initialPath: '/events/event-1' }
    );
    expect(
      screen.getByRole('link', {
        name: 'Pages.Event.Detail.OpenInExternalSystem:Eventor',
      })
    ).toHaveAttribute(
      'href',
      'https://eventor.orienteering.sport/Events/Show/77'
    );
    expect(
      screen.getByText('Pages.Event.Detail.RelayRace')
    ).toBeInTheDocument();
    expect(screen.getByText(/1\.08/)).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Detail.Status.Results.UNOFFICIAL')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Detail.Alert.UnpublishedTitle')
    ).toBeInTheDocument();
    expect(screen.getByText('Jan Novák')).toBeInTheDocument();
    expect(screen.queryByText('Entry form')).not.toBeInTheDocument();
  });

  it.each(['DONE', 'UPCOMING', 'DRAFT'] as const)(
    'explains the %s state',
    async primary => {
      await renderWithRouter(
        <EventInfoView
          event={buildEvent({
            statusSummary: {
              primary,
              lifecycle: primary,
              results: 'NONE',
              entries: 'CLOSED',
              entriesConfigured: false,
            },
          })}
        />,
        { initialPath: '/events/event-1' }
      );
      expect(
        screen.getByText(`Pages.Event.Detail.StatusText.Primary.${primary}`)
      ).toBeInTheDocument();
    }
  );

  it.each([
    [2 * 60 * 60 * 1000, 'CLOSING_SOON', 'text-closing'],
    [4 * 60 * 60 * 1000, 'OPEN', 'text-success'],
  ])(
    'shows the entries phase for a deadline in %i ms',
    async (offset, phase, colour) => {
      await renderWithRouter(
        <EventInfoView
          event={buildEvent({
            entriesCloseAt: new Date(Date.now() + offset).toISOString(),
          })}
        />,
        { initialPath: '/events/event-1' }
      );
      const label = screen.getByText(
        `Pages.Event.Detail.Status.Entries.${phase}`
      );
      expect(label.closest('span')).toHaveClass(colour);
    }
  );
});
