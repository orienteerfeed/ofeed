import { MockedProvider } from '@apollo/client/testing/react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AcceptInvitationPage } from '@/pages/Organizer/AcceptInvitationPage';
import {
  ACCEPT_EVENT_STAFF_INVITATION,
  ACCEPT_ORGANIZER_INVITATION,
  MY_ORGANIZER_ORGANIZATIONS,
} from '@/pages/Organizer/organizer.gql';

const navigate = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

const token = 'c'.repeat(48);

beforeEach(() => {
  navigate.mockClear();
});

describe('AcceptInvitationPage', () => {
  it('accepts an organization invitation only after an explicit click', async () => {
    const accept = vi.fn(() => ({
      data: { acceptOrganizerInvitation: 'org-1' },
    }));
    render(
      <MockedProvider
        mocks={[
          {
            request: {
              query: ACCEPT_ORGANIZER_INVITATION,
              variables: { token },
            },
            result: accept,
          },
          {
            request: { query: MY_ORGANIZER_ORGANIZATIONS },
            result: { data: { myOrganizerOrganizations: [] } },
          },
        ]}
      >
        <AcceptInvitationPage kind="organization" token={token} />
      </MockedProvider>
    );

    expect(accept).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Accept.Submit' })
    );
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: '/organizer/organizations/$organizationId',
        params: { organizationId: 'org-1' },
      })
    );
  });

  it.each([
    [410, 'BAD_USER_INPUT', 'Pages.Organizer.Accept.Expired'],
    [404, 'NOT_FOUND', 'Pages.Organizer.Accept.Invalid'],
    [403, 'FORBIDDEN', 'Pages.Organizer.Accept.WrongAccount'],
  ])(
    'explains a %s failure of an event invitation',
    async (status, code, text) => {
      render(
        <MockedProvider
          mocks={[
            {
              request: {
                query: ACCEPT_EVENT_STAFF_INVITATION,
                variables: { token },
              },
              result: {
                errors: [
                  {
                    message: 'Invitation problem',
                    extensions: { code, http: { status } },
                  },
                ],
              },
            },
          ]}
        >
          <AcceptInvitationPage kind="event" token={token} />
        </MockedProvider>
      );

      fireEvent.click(
        screen.getByRole('button', { name: 'Pages.Organizer.Accept.Submit' })
      );
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(navigate).not.toHaveBeenCalled();
    }
  );
});
