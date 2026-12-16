import type { MockLink } from '@apollo/client/testing';
import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  REMOVE_EVENT_INTEGRATION,
  REQUEST_EVENT_INTEGRATION_UPLOAD,
  SAVE_EVENT_INTEGRATION,
  type EventIntegration,
} from '@/pages/Event/Settings/event-integrations.gql';
import { OResultsCard } from '@/pages/Event/Settings/OResultsCard';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@/utils/toast', () => ({ toast: vi.fn() }));

const K = 'Pages.Event.Settings.Integrations.OResults';
const target = { eventId: 'race', provider: 'ORESULTS' as const };
const integration = (
  overrides: Partial<EventIntegration> = {}
): EventIntegration => ({
  ...target,
  available: true,
  enabled: false,
  hasApiKey: false,
  apiKeyHint: null,
  startListUploadedAt: null,
  resultsUploadedAt: null,
  lastErrorCode: null,
  lastErrorDetail: null,
  ...overrides,
});
const connected = integration({
  enabled: true,
  hasApiKey: true,
  apiKeyHint: '6789',
});

function show(
  value: EventIntegration,
  mocks: MockLink.MockedResponse[] = [],
  onChanged = vi.fn(async () => undefined)
) {
  render(
    <MockedProvider mocks={mocks}>
      <OResultsCard integration={value} onChanged={onChanged} />
    </MockedProvider>
  );
  return onChanged;
}
const keyField = () => screen.getByLabelText(`${K}.ApiKey`);
const saveButton = () =>
  screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' });
const enter = (value: string) =>
  fireEvent.change(keyField(), { target: { value } });

describe('OResultsCard', () => {
  it('connects the event with its key and clears the field', async () => {
    const save = vi.fn(() => ({ data: { saveEventIntegration: connected } }));
    const onChanged = show(integration(), [
      {
        request: {
          query: SAVE_EVENT_INTEGRATION,
          variables: { ...target, enabled: true, apiKey: 'test-key' },
        },
        result: save,
      },
    ]);
    expect(screen.getByText(`${K}.Status.NotConnected`)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(keyField()).toHaveAttribute('type', 'password');
    enter(' test-key ');
    fireEvent.click(saveButton());
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    expect(keyField()).toHaveValue('');
  });

  it('refuses a key with spaces without sending it', () => {
    show(integration());
    enter('two words');
    fireEvent.click(saveButton());
    expect(screen.getByRole('alert')).toHaveTextContent(`${K}.KeyInvalid`);
    expect(keyField()).toHaveAttribute('aria-invalid', 'true');
  });

  it('turns sending off and keeps the stored key', async () => {
    const save = vi.fn(() => ({ data: { saveEventIntegration: connected } }));
    show(connected, [
      {
        request: {
          query: SAVE_EVENT_INTEGRATION,
          variables: { ...target, enabled: false },
        },
        result: save,
      },
    ]);
    expect(keyField()).toHaveAttribute('placeholder', '••••••••6789');
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(saveButton());
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
  });

  it('explains why nothing is sent', () => {
    show({
      ...connected,
      lastErrorCode: 'REJECTED',
      lastErrorDetail: 'HTTP 400: Invalid API token',
    });
    expect(screen.getByText(`${K}.Status.Failing`)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(`${K}.Error.REJECTED`);
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid API token');
  });

  it('sends again and removes the integration after a confirmation', async () => {
    const request = vi.fn(() => ({
      data: { requestEventIntegrationUpload: connected },
    }));
    const remove = vi.fn(() => ({
      data: { removeEventIntegration: integration() },
    }));
    show(connected, [
      {
        request: {
          query: REQUEST_EVENT_INTEGRATION_UPLOAD,
          variables: target,
        },
        result: request,
      },
      {
        request: { query: REMOVE_EVENT_INTEGRATION, variables: target },
        result: remove,
      },
    ]);
    fireEvent.click(screen.getByRole('button', { name: `${K}.SendNow` }));
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    const removeButton = screen.getByRole('button', { name: `${K}.Remove` });
    await waitFor(() => expect(removeButton).toBeEnabled());
    fireEvent.click(removeButton);
    expect(screen.getByText(`${K}.RemoveText`)).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getAllByRole('button', { name: `${K}.Remove` }).at(-1)!
    );
    await waitFor(() => expect(remove).toHaveBeenCalledOnce());
  });
});
