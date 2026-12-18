import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { gql } from '@apollo/client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock('@/utils', () => ({ toast: mocks.toast }));

import { RentalCardDialog } from '@/pages/Event/Settings/RentalCardDialog';

const t = ((key: string) => key) as unknown as TFunction;

const MUTATION = gql`
  mutation CreateEventRentalCard($input: CreateEventRentalCardInput!) {
    createEventRentalCard(input: $input) {
      id
      cardNumber
      active
      returned
      isLent
    }
  }
`;

function successMock(
  active: boolean,
  cardNumber: number
): MockLink.MockedResponse {
  return {
    request: {
      query: MUTATION,
      variables: { input: { eventId: 'e1', cardNumber, active } },
    },
    result: {
      data: {
        createEventRentalCard: {
          __typename: 'EventRentalCard',
          id: '1',
          cardNumber,
          active,
          returned: false,
          isLent: false,
        },
      },
    },
  };
}

function renderDialog(mocksList: MockLink.MockedResponse[]) {
  const onOpenChange = vi.fn();
  const onCreated = vi.fn();
  render(
    <MockedProvider mocks={mocksList}>
      <RentalCardDialog
        t={t}
        eventId="e1"
        open
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />
    </MockedProvider>
  );
  return { onOpenChange, onCreated };
}

const cardInput = () =>
  screen.getByLabelText(
    'Pages.Event.Settings.Services.RentalCards.Dialog.CardNumber'
  );

beforeEach(() => vi.clearAllMocks());

describe('RentalCardDialog', () => {
  it('creates a card, closes and notifies the parent', async () => {
    const { onOpenChange, onCreated } = renderDialog([
      successMock(true, 8123456),
    ]);

    fireEvent.change(cardInput(), { target: { value: ' 8123456 ' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Services.RentalCards.Add',
      })
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('validates the card number before submitting', async () => {
    const { onCreated } = renderDialog([]);

    fireEvent.change(cardInput(), { target: { value: '-5' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Services.RentalCards.Add',
      })
    );

    expect(
      await screen.findByText(
        'Pages.Event.Settings.Services.RentalCards.Dialog.CardNumberInvalid'
      )
    ).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('shows an error toast when the mutation fails', async () => {
    const { result: _ignored, ...base } = successMock(true, 42);
    void _ignored;
    const failing: MockLink.MockedResponse = {
      ...base,
      error: new Error('Card exists'),
    };
    const { onCreated } = renderDialog([failing]);

    fireEvent.change(cardInput(), { target: { value: '42' } });
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Services.RentalCards.Add',
      })
    );

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Card exists',
          variant: 'error',
        })
      )
    );
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('resets and closes on cancel', () => {
    const { onOpenChange } = renderDialog([]);

    fireEvent.change(cardInput(), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Operations.Cancel' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(cardInput()).toHaveValue('');
  });
});
