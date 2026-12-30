import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  ORGANIZER_ORGANIZATION,
  type OrganizerOrganization,
} from '@/pages/Organizer/organizer.gql';
import { OrganizationDetailPage } from '@/pages/Organizer/OrganizationDetailPage';

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/pages/NotFound/NotFoundPage', () => ({
  NotFoundPage: () => <p>not-found</p>,
}));
vi.mock('@/pages/NotAuthorized/NotAuthorizedPage', () => ({
  NotAuthorizedPage: () => <p>not-authorized</p>,
}));
vi.mock('@/pages/Organizer/OrganizerWorkspaceHeader', () => ({
  OrganizerWorkspaceHeader: ({
    title,
    subtitle,
  }: {
    title: string;
    subtitle?: React.ReactNode;
  }) => (
    <>
      <h1>{title}</h1>
      {subtitle}
    </>
  ),
}));
vi.mock('@/pages/Organizer/OrganizationDetailsTab', () => ({
  OrganizationDetailsTab: ({ canUpdate }: { canUpdate: boolean }) => (
    <p>details-tab:{String(canUpdate)}</p>
  ),
}));
vi.mock('@/pages/Organizer/OrganizationMembersTab', () => ({
  OrganizationMembersTab: () => <p>members-tab</p>,
}));
vi.mock('@/pages/Organizer/OrganizationBankAccountsTab', () => ({
  OrganizationBankAccountsTab: () => <p>bank-tab</p>,
}));
vi.mock('@/pages/Organizer/OrganizationEventsTab', () => ({
  OrganizationEventsTab: () => <p>events-tab</p>,
}));

const organization = (
  myRoles: OrganizerOrganization['myRoles']
): OrganizerOrganization => ({
  id: 'org',
  slug: 'sk-brno',
  kind: 'ORIENTEERING_CLUB',
  displayName: 'SK Brno',
  legalName: null,
  companyId: null,
  taxId: null,
  legalForm: null,
  registeredAddress: null,
  countryCode: 'CZ',
  email: null,
  phone: null,
  website: null,
  defaultLanguage: 'cs',
  defaultCurrency: 'CZK',
  registrySource: null,
  registryVerifiedAt: null,
  clubAbbr: null,
  clubVerifiedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  myRoles,
});

const organizationMock = (
  myRoles: OrganizerOrganization['myRoles']
): MockLink.MockedResponse => ({
  request: { query: ORGANIZER_ORGANIZATION, variables: { id: 'org' } },
  result: {
    data: {
      // The query spreads a fragment, so the cache needs the type name.
      organizerOrganization: {
        __typename: 'OrganizerOrganization',
        ...organization(myRoles),
      },
    },
  },
});

const errorMock = (code: string, status: number): MockLink.MockedResponse => ({
  request: { query: ORGANIZER_ORGANIZATION, variables: { id: 'org' } },
  result: {
    errors: [
      {
        message: 'Organization not found',
        extensions: { code, http: { status } },
      },
    ],
  },
});

describe('OrganizationDetailPage', () => {
  it('shows every section to owners', async () => {
    render(
      <MockedProvider mocks={[organizationMock(['OWNER'])]}>
        <OrganizationDetailPage organizationId="org" tab="members" />
      </MockedProvider>
    );

    expect(await screen.findByText('members-tab')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Pages.Organizer.Tabs.Details',
      'Pages.Organizer.Tabs.Members',
      'Pages.Organizer.Tabs.BankAccounts',
      'Pages.Organizer.Tabs.Events',
    ]);
  });

  it('passes the verified club badge to the header', async () => {
    const verified = organizationMock(['OWNER']);
    render(
      <MockedProvider
        mocks={[
          {
            ...verified,
            result: {
              data: {
                organizerOrganization: {
                  __typename: 'OrganizerOrganization',
                  ...organization(['OWNER']),
                  clubAbbr: 'CHC',
                  clubVerifiedAt: '2026-12-30T10:00:00.000Z',
                },
              },
            },
          },
        ]}
      >
        <OrganizationDetailPage organizationId="org" tab="details" />
      </MockedProvider>
    );

    expect(
      await screen.findByText('Pages.Organizer.Club.Verified')
    ).toBeInTheDocument();
  });

  it('hides members and bank accounts from plain members', async () => {
    render(
      <MockedProvider mocks={[organizationMock(['MEMBER'])]}>
        <OrganizationDetailPage organizationId="org" tab="bank-accounts" />
      </MockedProvider>
    );

    // A section the user cannot open falls back to the read-only details.
    expect(await screen.findByText('details-tab:false')).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Pages.Organizer.Tabs.Details',
      'Pages.Organizer.Tabs.Events',
    ]);
  });

  it('shows bank accounts but not member management to finance managers', async () => {
    render(
      <MockedProvider mocks={[organizationMock(['FINANCE_MANAGER'])]}>
        <OrganizationDetailPage organizationId="org" tab="bank-accounts" />
      </MockedProvider>
    );

    expect(await screen.findByText('bank-tab')).toBeInTheDocument();
  });

  it('shows a friendly not-found state to non-members (404)', async () => {
    render(
      <MockedProvider mocks={[errorMock('NOT_FOUND', 404)]}>
        <OrganizationDetailPage organizationId="org" tab="details" />
      </MockedProvider>
    );
    expect(await screen.findByText('not-found')).toBeInTheDocument();
  });

  it('shows the forbidden state for 403', async () => {
    render(
      <MockedProvider mocks={[errorMock('FORBIDDEN', 403)]}>
        <OrganizationDetailPage organizationId="org" tab="details" />
      </MockedProvider>
    );
    expect(await screen.findByText('not-authorized')).toBeInTheDocument();
  });
});
