import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EventDataSourceCard } from '@/pages/Event/Settings/EventDataSourceCard';
import {
  EVENT_DATA_SOURCE_SETTINGS,
  SET_EVENT_DATA_SOURCE,
  type EventDataSourceSettings,
} from '@/pages/Organizer/organizer.gql';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@/utils/toast', () => ({ toast: vi.fn() }));

const K = 'Pages.Event.Settings.DataSource';

const settings = (
  overrides: Partial<EventDataSourceSettings> = {}
): EventDataSourceSettings => ({
  eventId: 'race',
  source: null,
  detected: [],
  suggested: null,
  orisLinked: true,
  allowed: ['OFEED', 'ORIS', 'QUICKEVENT', 'MEOS', 'IOF_XML'],
  ...overrides,
});

const settingsMock = (
  value: EventDataSourceSettings
): MockLink.MockedResponse => ({
  request: {
    query: EVENT_DATA_SOURCE_SETTINGS,
    variables: { eventId: 'race' },
  },
  result: { data: { eventDataSourceSettings: value } },
});

const radio = (source: string) =>
  screen.getByRole('radio', { name: new RegExp(`${K}\\.Source\\.${source}`) });

describe('EventDataSourceCard', () => {
  it('warns about an unset source and applies the suggestion', async () => {
    const save = vi.fn(() => ({
      data: {
        setEventDataSource: settings({
          source: 'QUICKEVENT',
          detected: ['QUICKEVENT'],
        }),
      },
    }));
    const onChanged = vi.fn();
    render(
      <MockedProvider
        mocks={[
          settingsMock(
            settings({ detected: ['QUICKEVENT'], suggested: 'QUICKEVENT' })
          ),
          {
            request: {
              query: SET_EVENT_DATA_SOURCE,
              variables: { eventId: 'race', source: 'QUICKEVENT' },
            },
            result: save,
          },
        ]}
      >
        <EventDataSourceCard eventId="race" canUpdate onChanged={onChanged} />
      </MockedProvider>
    );

    expect(await screen.findByText(`${K}.NotSet.Title`)).toBeInTheDocument();
    expect(
      screen.getByText(`${K}.Detected(${K}.Source.QUICKEVENT)`)
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: `${K}.UseSuggestion(${K}.Source.QUICKEVENT)`,
      })
    );

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    await waitFor(() => expect(radio('QUICKEVENT')).toBeChecked());
    expect(screen.queryByText(`${K}.NotSet.Title`)).not.toBeInTheDocument();
  });

  it('offers ORIS only for an ORIS-linked event', async () => {
    render(
      <MockedProvider
        mocks={[settingsMock(settings({ source: 'OFEED', orisLinked: false }))]}
      >
        <EventDataSourceCard eventId="race" canUpdate />
      </MockedProvider>
    );

    await screen.findByText(`${K}.Legend`);
    expect(radio('ORIS')).toBeDisabled();
    expect(screen.getByText(`${K}.OrisNotLinked`)).toBeInTheDocument();
    expect(radio('OFEED')).toBeChecked();
    expect(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    ).toBeDisabled();
  });

  it('locks sources that could not keep the existing data in sync', async () => {
    render(
      <MockedProvider
        mocks={[
          settingsMock(
            settings({
              source: 'QUICKEVENT',
              detected: ['QUICKEVENT'],
              allowed: ['QUICKEVENT', 'IOF_XML'],
            })
          ),
        ]}
      >
        <EventDataSourceCard eventId="race" canUpdate />
      </MockedProvider>
    );

    await screen.findByText(`${K}.Legend`);
    expect(radio('QUICKEVENT')).toBeChecked();
    expect(radio('IOF_XML')).toBeEnabled();
    for (const source of ['OFEED', 'ORIS', 'MEOS']) {
      expect(radio(source)).toBeDisabled();
    }
    expect(screen.getAllByText(`${K}.Locked`)).toHaveLength(3);
    expect(screen.getByText(`${K}.LockHint`)).toBeInTheDocument();
  });

  it('shows why the server refused a locked change', async () => {
    render(
      <MockedProvider
        mocks={[
          settingsMock(settings({ source: 'ORIS', detected: ['ORIS'] })),
          {
            request: {
              query: SET_EVENT_DATA_SOURCE,
              variables: { eventId: 'race', source: 'MEOS' },
            },
            result: {
              errors: [
                {
                  message:
                    'The event already holds data from ORIS, which the new data source could not keep in sync without duplicates.',
                  extensions: { code: 'DATA_SOURCE_LOCKED' },
                },
              ],
            },
          },
        ]}
      >
        <EventDataSourceCard eventId="race" canUpdate />
      </MockedProvider>
    );

    await screen.findByText(`${K}.Legend`);
    fireEvent.click(radio('MEOS'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    );

    expect(await screen.findByText(`${K}.SaveFailed`)).toBeInTheDocument();
    expect(
      screen.getByText(/already holds data from ORIS/)
    ).toBeInTheDocument();
  });

  it('is read-only without the integrations permission', async () => {
    render(
      <MockedProvider mocks={[settingsMock(settings({ source: 'MEOS' }))]}>
        <EventDataSourceCard eventId="race" canUpdate={false} />
      </MockedProvider>
    );

    await screen.findByText(`${K}.Legend`);
    expect(radio('OFEED')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Pages.Organizer.Common.Save' })
    ).not.toBeInTheDocument();
    expect(screen.getByText(`${K}.ReadOnly`)).toBeInTheDocument();
  });
});
