import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  EVENT_CASHDESK_SETTINGS,
  SET_EVENT_CASHDESK_REFUND_LIMIT,
} from '@/pages/Event/Office/useOfficeData';
import { EventCashdeskCard } from '@/pages/Event/Settings/EventCashdeskCard';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../../utils/translate');
  return { useTranslation: () => ({ t: translate }) };
});

const settings = (refundLimitMinor: number | null) => ({
  eventId: 'race',
  currency: 'CZK',
  refundLimitMinor,
});

function setup(current: number | null, next?: number | null, canUpdate = true) {
  const save = vi.fn(() => ({
    data: { setEventCashdeskRefundLimit: settings(next ?? null) },
  }));
  render(
    <MockedProvider
      mocks={[
        {
          request: {
            query: EVENT_CASHDESK_SETTINGS,
            variables: { eventId: 'race' },
          },
          result: { data: { eventCashdeskSettings: settings(current) } },
        },
        {
          request: {
            query: SET_EVENT_CASHDESK_REFUND_LIMIT,
            variables: { eventId: 'race', refundLimitMinor: next ?? null },
          },
          result: save,
        },
      ]}
    >
      <EventCashdeskCard eventId="race" canUpdate={canUpdate} />
    </MockedProvider>
  );
  return save;
}
const input = () => screen.findByLabelText('Limit per entry (CZK)');
const button = () => screen.getByRole('button', { name: 'Save' });

describe('EventCashdeskCard', () => {
  it('saves a limit in minor units', async () => {
    const save = setup(null, 50_050);
    fireEvent.change(await input(), { target: { value: '500,50' } });
    fireEvent.click(button());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByLabelText('Limit per entry (CZK)')).toHaveValue(
        '500.50'
      )
    );
    expect(button()).toBeDisabled();
  });

  it('clears the limit and refuses zero', async () => {
    const save = setup(50_000, null);
    fireEvent.change(await input(), { target: { value: '0' } });
    expect(button()).toBeDisabled();
    fireEvent.change(await input(), { target: { value: '' } });
    fireEvent.click(button());
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it('is read-only without payments.refund', async () => {
    setup(50_000, null, false);
    expect(await input()).toBeDisabled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
