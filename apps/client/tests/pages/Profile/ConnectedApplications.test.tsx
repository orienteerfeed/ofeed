import { MockedProvider } from '@apollo/client/testing/react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  MY_CONNECTED_APPLICATIONS,
  REVOKE_CONNECTED_APPLICATION,
} from '@/pages/Connect/connect.graphql';
import {
  ConnectedApplications,
  connectorEndpoint,
} from '@/pages/Profile/ConnectedApplications';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) };
});

const data = (apps: number) => ({
  myConnectedApplications: Array.from({ length: apps }, (_, index) => ({
    id: `g${index + 1}`,
    clientName: `Assistant ${index + 1}`,
    clientUri: null,
    logoUri: null,
    verified: false,
    disabled: false,
    scopes: ['events:read', 'entries:write'],
    createdAt: '2026-12-01T10:00:00.000Z',
    lastUsedAt: null,
  })),
  myConnectorUsage: {
    suspended: false,
    dayUnits: 120,
    monthUnits: 900,
    dayLimit: 2000,
    monthLimit: 30000,
    dayResetAt: '2026-12-20T00:00:00.000Z',
    monthResetAt: '2027-01-01T00:00:00.000Z',
  },
});

describe('ConnectedApplications', () => {
  it('lists connections with permissions and quota usage', async () => {
    render(
      <MockedProvider
        mocks={[
          {
            request: { query: MY_CONNECTED_APPLICATIONS },
            result: { data: data(2) },
          },
        ]}
      >
        <ConnectedApplications />
      </MockedProvider>
    );
    expect(await screen.findByText('Assistant 1')).toBeInTheDocument();
    expect(
      screen.getAllByText('Connector.Scopes.entries_write.Title')
    ).toHaveLength(2);
    const meter = screen.getByRole('meter', {
      name: 'Connector.Profile.Today',
    });
    expect(meter).toHaveAttribute('aria-valuenow', '120');
    expect(meter).toHaveAttribute('aria-valuemax', '2000');
    expect(screen.getByText(connectorEndpoint())).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Connector.Profile.RevokeAll' })
    ).toBeInTheDocument();
  });

  it('revokes one connection after confirmation', async () => {
    const revoke = vi.fn(() => ({
      data: { revokeConnectedApplication: true },
    }));
    render(
      <MockedProvider
        mocks={[
          {
            request: { query: MY_CONNECTED_APPLICATIONS },
            result: { data: data(1) },
          },
          {
            request: {
              query: REVOKE_CONNECTED_APPLICATION,
              variables: { id: 'g1' },
            },
            result: revoke,
          },
          {
            request: { query: MY_CONNECTED_APPLICATIONS },
            result: { data: data(0) },
          },
        ]}
      >
        <ConnectedApplications />
      </MockedProvider>
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Connector.Profile.RevokeLabel(Assistant 1)',
      })
    );
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Connector.Profile.Revoke' })
    );
    await waitFor(() => expect(revoke).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText('Connector.Profile.Empty')
    ).toBeInTheDocument();
  });
});
