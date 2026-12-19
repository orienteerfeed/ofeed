import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  APPROVE_CONNECTOR_AUTHORIZATION,
  CONNECTOR_AUTHORIZATION_REQUEST,
  DENY_CONNECTOR_AUTHORIZATION,
} from '@/pages/Connect/connect.graphql';
import { ConnectConsentPage } from '@/pages/Connect/ConnectConsentPage';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) };
});
vi.mock('@/templates', () => ({
  AuthPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

const assign = vi.fn();
Object.defineProperty(window, 'location', {
  configurable: true,
  value: { ...window.location, assign, origin: 'https://ofeed.live' },
});
afterEach(() => assign.mockClear());

const requestMock = (verified: boolean) => ({
  request: {
    query: CONNECTOR_AUTHORIZATION_REQUEST,
    variables: { requestId: 'req-1' },
  },
  result: {
    data: {
      connectorAuthorizationRequest: {
        requestId: 'req-1',
        scopes: ['events:read', 'entries:write', 'organizer:read'],
        previouslyGrantedScopes: [],
        expiresAt: '2026-12-19T12:10:00.000Z',
        client: {
          name: 'Assistant',
          clientUri: 'https://assistant.example',
          logoUri: null,
          registrationType: verified ? 'PRE' : 'DCR',
          verified,
          redirectHost: 'assistant.example',
        },
      },
    },
  },
});

describe('ConnectConsentPage', () => {
  it('shows the client, an unverified warning and scopes grouped by purpose', async () => {
    render(
      <MockedProvider mocks={[requestMock(false)]}>
        <ConnectConsentPage requestId="req-1" error={null} />
      </MockedProvider>
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Connector.Consent.Title(Assistant)',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Connector.Consent.UnverifiedWarning')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Connector.Consent.RedirectHost(assistant.example)')
    ).toBeInTheDocument();
    const groups = screen
      .getAllByRole('heading', { level: 3 })
      .map(node => node.textContent);
    expect(groups).toEqual([
      'Connector.Groups.public',
      'Connector.Groups.registration',
      'Connector.Groups.organizer',
    ]);
    expect(
      screen.getByText('Connector.Scopes.entries_write.Title')
    ).toBeInTheDocument();
    // Write scopes are labelled as such.
    expect(screen.getAllByText('Connector.Common.CanChange')).toHaveLength(1);
  });

  it('navigates only to the redirect URL the server returns after approval', async () => {
    const approve = {
      request: {
        query: APPROVE_CONNECTOR_AUTHORIZATION,
        variables: { requestId: 'req-1' },
      },
      result: {
        data: {
          approveConnectorAuthorization: {
            redirectUrl:
              'https://assistant.example/cb?code=abc&state=xyz&iss=https%3A%2F%2Fofeed.live',
          },
        },
      },
    };
    render(
      <MockedProvider mocks={[requestMock(true), approve]}>
        <ConnectConsentPage requestId="req-1" error={null} />
      </MockedProvider>
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Connector.Consent.Allow(Assistant)',
      })
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'https://assistant.example/cb?code=abc&state=xyz&iss=https%3A%2F%2Fofeed.live'
      )
    );
    expect(
      screen.getByRole('button', { name: 'Connector.Consent.Deny' })
    ).toBeDisabled();
  });

  it('returns the denial to the client', async () => {
    const deny = {
      request: {
        query: DENY_CONNECTOR_AUTHORIZATION,
        variables: { requestId: 'req-1' },
      },
      result: {
        data: {
          denyConnectorAuthorization: {
            redirectUrl: 'https://assistant.example/cb?error=access_denied',
          },
        },
      },
    };
    render(
      <MockedProvider mocks={[requestMock(true), deny]}>
        <ConnectConsentPage requestId="req-1" error={null} />
      </MockedProvider>
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Connector.Consent.Deny' })
    );
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'https://assistant.example/cb?error=access_denied'
      )
    );
  });

  it('explains an expired request without offering a decision', async () => {
    const expired = {
      request: {
        query: CONNECTOR_AUTHORIZATION_REQUEST,
        variables: { requestId: 'req-1' },
      },
      result: {
        errors: [
          { message: 'expired', extensions: { code: 'CONSENT_NOT_FOUND' } },
        ],
      },
    };
    render(
      <MockedProvider mocks={[expired]}>
        <ConnectConsentPage requestId="req-1" error={null} />
      </MockedProvider>
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Connector.Consent.Errors.CONSENT_NOT_FOUND'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows a server-side OAuth error without loading anything', () => {
    render(
      <MockedProvider mocks={[]}>
        <ConnectConsentPage requestId={null} error="invalid_client" />
      </MockedProvider>
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Connector.Consent.Errors.invalid_client'
    );
    expect(assign).not.toHaveBeenCalled();
  });
});
