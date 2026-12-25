import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EventTimingPrecisionCard } from '@/pages/Event/Settings/EventTimingPrecisionCard';
import {
  EVENT_TIMING_SETTINGS,
  SET_EVENT_TIMING_PRECISION,
  type EventTimingSettings,
} from '@/pages/Organizer/organizer.gql';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});

const settings = (
  overrides: Partial<EventTimingSettings> = {}
): EventTimingSettings => ({
  eventId: 'race',
  precision: 'SECONDS',
  precisionMs: 1000,
  allowedPrecisions: ['SECONDS', 'TENTHS', 'HUNDREDTHS'],
  rulesetId: null,
  rulesetVersion: null,
  ...overrides,
});

const settingsMock = (value: EventTimingSettings): MockLink.MockedResponse => ({
  request: { query: EVENT_TIMING_SETTINGS, variables: { eventId: 'race' } },
  result: { data: { eventTimingSettings: value } },
});

const radio = (precision: string) =>
  screen.getByRole('radio', {
    name: new RegExp(`Organizer\\.Precision\\.${precision}`),
  });

describe('EventTimingPrecisionCard', () => {
  it('offers only the precisions allowed by the ruleset and explains why', async () => {
    render(
      <MockedProvider
        mocks={[
          settingsMock(
            settings({
              allowedPrecisions: ['SECONDS'],
              rulesetId: 'cz-ob',
              rulesetVersion: '2026',
            })
          ),
        ]}
      >
        <EventTimingPrecisionCard eventId="race" canUpdate />
      </MockedProvider>
    );

    await screen.findByText('Pages.Event.Settings.Timing.Legend');
    expect(radio('SECONDS')).toBeEnabled();
    expect(radio('SECONDS')).toBeChecked();
    expect(radio('TENTHS')).toBeDisabled();
    expect(radio('HUNDREDTHS')).toBeDisabled();
    expect(
      screen.getByText('Pages.Event.Settings.Timing.SecondsOnly(cz-ob 2026)')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    ).toBeDisabled();
  });

  it('saves a newly selected precision', async () => {
    const save = vi.fn(() => ({
      data: {
        setEventTimingPrecision: settings({
          precision: 'HUNDREDTHS',
          precisionMs: 10,
        }),
      },
    }));
    render(
      <MockedProvider
        mocks={[
          settingsMock(settings()),
          {
            request: {
              query: SET_EVENT_TIMING_PRECISION,
              variables: { eventId: 'race', precision: 'HUNDREDTHS' },
            },
            result: save,
          },
        ]}
      >
        <EventTimingPrecisionCard eventId="race" canUpdate />
      </MockedProvider>
    );

    await screen.findByText('Pages.Event.Settings.Timing.Legend');
    expect(
      screen.queryByText(
        /Pages\.Event\.Settings\.Timing\.(Restricted|SecondsOnly)/
      )
    ).not.toBeInTheDocument();
    fireEvent.click(radio('HUNDREDTHS'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    );

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    await waitFor(() => expect(radio('HUNDREDTHS')).toBeChecked());
  });

  it('is read-only without the update permission', async () => {
    render(
      <MockedProvider mocks={[settingsMock(settings())]}>
        <EventTimingPrecisionCard eventId="race" canUpdate={false} />
      </MockedProvider>
    );

    await screen.findByText('Pages.Event.Settings.Timing.Legend');
    expect(radio('TENTHS')).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Pages.Organizer.Common.Save' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Settings.Timing.ReadOnly')
    ).toBeInTheDocument();
  });
});
