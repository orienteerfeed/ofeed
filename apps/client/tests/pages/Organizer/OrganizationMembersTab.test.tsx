import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  INVITE_ORGANIZER_MEMBER,
  ORGANIZER_MEMBERS,
  SET_ORGANIZER_MEMBER_ROLES,
  type OrganizerMember,
} from '@/pages/Organizer/organizer.gql';
import { OrganizationMembersTab } from '@/pages/Organizer/OrganizationMembersTab';
import { organizationCapabilities } from '@/pages/Organizer/organizer.utils';

vi.mock('react-i18next', async () => {
  const { translate } = await import('./i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});

const owner = organizationCapabilities(['OWNER']);

const member = (
  userId: number,
  firstname: string,
  roles: OrganizerMember['roles']
): OrganizerMember => ({
  userId,
  firstname,
  lastname: 'Runner',
  email: `${firstname.toLowerCase()}@example.test`,
  roles,
  createdAt: '2026-12-01T10:00:00.000Z',
});

const membersMock = (members: OrganizerMember[]): MockLink.MockedResponse => ({
  request: { query: ORGANIZER_MEMBERS, variables: { organizationId: 'org' } },
  result: { data: { organizerMembers: members } },
  maxUsageCount: Number.POSITIVE_INFINITY,
});

function renderTab(mocks: MockLink.MockedResponse[], capabilities = owner) {
  return render(
    <MockedProvider mocks={mocks}>
      <OrganizationMembersTab
        organizationId="org"
        capabilities={capabilities}
      />
    </MockedProvider>
  );
}

describe('OrganizationMembersTab', () => {
  it('saves edited roles of a member', async () => {
    const setRoles = vi.fn(() => ({
      data: { setOrganizerMemberRoles: true },
    }));
    renderTab([
      membersMock([
        member(1, 'Alice', ['OWNER']),
        member(2, 'Bob', ['MEMBER']),
      ]),
      {
        request: {
          query: SET_ORGANIZER_MEMBER_ROLES,
          variables: {
            organizationId: 'org',
            userId: 2,
            roles: ['ADMINISTRATOR', 'MEMBER'],
          },
        },
        result: setRoles,
      },
    ]);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Bob Runner)',
      })
    );
    fireEvent.click(
      within(screen.getByRole('table')).getByRole('checkbox', {
        name: 'Organizer.Roles.Organization.ADMINISTRATOR',
      })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    );

    await waitFor(() => expect(setRoles).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Pages.Organizer.Common.Save' })
      ).not.toBeInTheDocument()
    );
  });

  it('blocks removing the owner role from the last owner before calling the server', async () => {
    renderTab([
      membersMock([
        member(1, 'Alice', ['OWNER']),
        member(2, 'Bob', ['MEMBER']),
      ]),
    ]);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Alice Runner)',
      })
    );
    fireEvent.click(
      within(screen.getByRole('table')).getByRole('checkbox', {
        name: 'Organizer.Roles.Organization.MEMBER',
      })
    );
    fireEvent.click(
      within(screen.getByRole('table')).getByRole('checkbox', {
        name: 'Organizer.Roles.Organization.OWNER',
      })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    );

    expect(
      await screen.findByText('Pages.Organizer.Members.LastOwner')
    ).toBeInTheDocument();
  });

  it('explains the server last-owner conflict (409) instead of a raw error', async () => {
    renderTab([
      membersMock([
        member(1, 'Alice', ['OWNER']),
        member(3, 'Carol', ['OWNER']),
      ]),
      {
        request: {
          query: SET_ORGANIZER_MEMBER_ROLES,
          variables: { organizationId: 'org', userId: 3, roles: ['MEMBER'] },
        },
        result: {
          errors: [
            {
              message: 'An organization must keep at least one owner.',
              extensions: { code: 'CONFLICT', http: { status: 409 } },
            },
          ],
        },
      },
    ]);

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Carol Runner)',
      })
    );
    fireEvent.click(
      within(screen.getByRole('table')).getByRole('checkbox', {
        name: 'Organizer.Roles.Organization.MEMBER',
      })
    );
    fireEvent.click(
      within(screen.getByRole('table')).getByRole('checkbox', {
        name: 'Organizer.Roles.Organization.OWNER',
      })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Common.Save' })
    );

    expect(
      await screen.findByText('Pages.Organizer.Members.LastOwnerTitle')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('An organization must keep at least one owner.')
    ).not.toBeInTheDocument();
  });

  it('shows the invitation link exactly once', async () => {
    const token = 'a'.repeat(48);
    renderTab([
      membersMock([member(1, 'Alice', ['OWNER'])]),
      {
        request: {
          query: INVITE_ORGANIZER_MEMBER,
          variables: {
            organizationId: 'org',
            email: 'new.member@example.test',
            roles: ['MEMBER'],
          },
        },
        result: {
          data: {
            inviteOrganizerMember: {
              id: 'inv',
              email: 'new.member@example.test',
              expiresAt: '2026-12-21T10:00:00.000Z',
              token,
            },
          },
        },
      },
    ]);

    fireEvent.change(
      await screen.findByLabelText('Pages.Organizer.Invite.Email'),
      { target: { value: ' New.Member@example.test ' } }
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Invite.Submit' })
    );

    const link = await screen.findByLabelText('Organizer.Invitation.LinkLabel');
    expect(link).toHaveValue(
      `${window.location.origin}/organizer/invitations/organization/${token}`
    );
    expect(screen.getByLabelText('Pages.Organizer.Invite.Email')).toHaveValue(
      ''
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Organizer.Invitation.Dismiss' })
    );
    expect(
      screen.queryByLabelText('Organizer.Invitation.LinkLabel')
    ).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain(token);
  });

  it('rejects an invalid invitation e-mail locally', async () => {
    renderTab([membersMock([member(1, 'Alice', ['OWNER'])])]);
    fireEvent.change(
      await screen.findByLabelText('Pages.Organizer.Invite.Email'),
      { target: { value: 'not-an-email' } }
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Invite.Submit' })
    );
    expect(
      await screen.findByText('Pages.Organizer.Validation.Email')
    ).toBeInTheDocument();
  });

  it('hides management actions and invitations from members who cannot manage', async () => {
    renderTab(
      [
        membersMock([
          member(1, 'Alice', ['OWNER']),
          member(2, 'Bob', ['MEMBER']),
        ]),
      ],
      organizationCapabilities(['EVENT_MANAGER'])
    );

    expect(await screen.findByText('Bob Runner')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /EditRolesOf/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Organizer.Invite.Title')
    ).not.toBeInTheDocument();
  });

  it('locks the owner role for administrators', async () => {
    renderTab(
      [
        membersMock([
          member(1, 'Alice', ['OWNER']),
          member(2, 'Bob', ['MEMBER']),
        ]),
      ],
      organizationCapabilities(['ADMINISTRATOR'])
    );

    expect(
      await screen.findByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Alice Runner)',
      })
    ).toBeDisabled();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Bob Runner)',
      })
    );
    expect(
      within(screen.getByRole('table')).getByRole('checkbox', {
        name: 'Organizer.Roles.Organization.OWNER',
      })
    ).toBeDisabled();
  });
});
