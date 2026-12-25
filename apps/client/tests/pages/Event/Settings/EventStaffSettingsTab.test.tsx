import { MockedProvider } from '@apollo/client/testing/react';
import { MY_EVENT_ACCESS } from '@/lib/event-access';
import type { MockLink } from '@apollo/client/testing';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EventAccessState } from '@/hooks/useEventAccess';
import type { EventUiPermission } from '@/lib/event-access';
import { EventStaffSettingsTab } from '@/pages/Event/Settings/EventStaffSettingsTab';
import {
  EVENT_STAFF,
  INVITE_EVENT_STAFF,
  MY_ORGANIZER_ORGANIZATIONS,
  TRANSFER_EVENT_OWNERSHIP,
  type EventStaffMember,
} from '@/pages/Organizer/organizer.gql';

vi.mock('react-i18next', async () => {
  const { translate } = await import('../../Organizer/i18n-mock');
  return { useTranslation: () => ({ t: translate }) };
});

const access = (
  permissions: EventUiPermission[],
  roles: string[] = []
): EventAccessState => ({
  loading: false,
  error: null,
  roles,
  organizationId: null,
  can: permission => permissions.includes(permission),
});

const staffMember = (
  userId: number,
  firstname: string,
  roles: EventStaffMember['roles']
): EventStaffMember => ({
  userId,
  firstname,
  lastname: 'Runner',
  email: `${firstname.toLowerCase()}@example.test`,
  roles,
  createdAt: '2026-12-01T10:00:00.000Z',
});

const staffMock: MockLink.MockedResponse = {
  request: { query: EVENT_STAFF, variables: { eventId: 'race' } },
  result: {
    data: {
      eventStaff: [
        staffMember(1, 'Olga', ['OWNER']),
        staffMember(2, 'Rudolf', ['REFEREE']),
      ],
    },
  },
  maxUsageCount: Number.POSITIVE_INFINITY,
};

const organizationsMock: MockLink.MockedResponse = {
  request: { query: MY_ORGANIZER_ORGANIZATIONS },
  result: { data: { myOrganizerOrganizations: [] } },
  maxUsageCount: Number.POSITIVE_INFINITY,
};

describe('EventStaffSettingsTab', () => {
  it('shows the team read-only to staff who may only read it', async () => {
    render(
      <MockedProvider mocks={[staffMock]}>
        <EventStaffSettingsTab
          eventId="race"
          access={access(['event.read', 'event.members.read'], ['REFEREE'])}
        />
      </MockedProvider>
    );

    expect(await screen.findByText('Rudolf Runner')).toBeInTheDocument();
    expect(
      screen.getByText('Organizer.Roles.Event.REFEREE')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /EditRolesOf/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Organizer.Invite.Title')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Event.Settings.Staff.Transfer.Title')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Event.Settings.Staff.Workspace.Title')
    ).not.toBeInTheDocument();
  });

  it('gives managers role editing and invitations but not ownership transfer', async () => {
    render(
      <MockedProvider mocks={[staffMock]}>
        <EventStaffSettingsTab
          eventId="race"
          access={access(
            ['event.read', 'event.members.read', 'event.members.manage'],
            ['EVENT_DIRECTOR']
          )}
        />
      </MockedProvider>
    );

    expect(
      await screen.findByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Rudolf Runner)',
      })
    ).toBeInTheDocument();
    // The owner row is changed only through an ownership transfer.
    expect(
      screen.queryByRole('button', {
        name: 'Pages.Organizer.Members.EditRolesOf(Olga Runner)',
      })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Pages.Organizer.Invite.Title')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Event.Settings.Staff.Transfer.Title')
    ).not.toBeInTheDocument();
  });

  it('offers ownership transfer and workspace assignment to the owner', async () => {
    render(
      <MockedProvider mocks={[staffMock, organizationsMock]}>
        <EventStaffSettingsTab
          eventId="race"
          access={access(
            [
              'event.read',
              'event.members.read',
              'event.members.manage',
              'event.ownership.transfer',
            ],
            ['OWNER']
          )}
        />
      </MockedProvider>
    );

    expect(
      await screen.findByText('Pages.Event.Settings.Staff.Transfer.Title')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Settings.Staff.Workspace.Title')
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', {
        name: 'Pages.Event.Settings.Staff.Transfer.Submit',
      })
    ).toBeDisabled();
  });

  it('shows the staff invitation link once and never offers the owner role', async () => {
    const token = 'b'.repeat(48);
    render(
      <MockedProvider
        mocks={[
          staffMock,
          {
            request: {
              query: INVITE_EVENT_STAFF,
              variables: {
                eventId: 'race',
                email: 'starter@example.test',
                roles: ['STARTER'],
              },
            },
            result: {
              data: {
                inviteEventStaff: {
                  id: 'inv',
                  email: 'starter@example.test',
                  expiresAt: '2026-12-21T10:00:00.000Z',
                  token,
                },
              },
            },
          },
        ]}
      >
        <EventStaffSettingsTab
          eventId="race"
          access={access(['event.members.read', 'event.members.manage'])}
        />
      </MockedProvider>
    );

    await screen.findByText('Rudolf Runner');
    expect(
      screen.queryByRole('checkbox', { name: 'Organizer.Roles.Event.OWNER' })
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Pages.Organizer.Invite.Email'), {
      target: { value: 'starter@example.test' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Organizer.Roles.Event.STARTER' })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Organizer.Invite.Submit' })
    );

    expect(
      await screen.findByLabelText('Organizer.Invitation.LinkLabel')
    ).toHaveValue(
      `${window.location.origin}/organizer/invitations/event/${token}`
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Organizer.Invitation.Dismiss' })
    );
    await waitFor(() => expect(document.body.innerHTML).not.toContain(token));
  });

  it('renders nothing but a notice without the read permission', () => {
    render(
      <MockedProvider mocks={[]}>
        <EventStaffSettingsTab eventId="race" access={access(['event.read'])} />
      </MockedProvider>
    );
    expect(
      screen.getByText('Pages.Event.Settings.Staff.NoAccess')
    ).toBeInTheDocument();
  });

  it('transfers ownership only after confirmation', async () => {
    const transfer = vi.fn(() => ({ data: { transferEventOwnership: true } }));
    render(
      <MockedProvider
        mocks={[
          staffMock,
          organizationsMock,
          {
            request: {
              query: TRANSFER_EVENT_OWNERSHIP,
              variables: {
                eventId: 'race',
                newOwnerUserId: 2,
                keepPreviousOwnerAsDirector: false,
              },
            },
            result: transfer,
          },
          {
            request: { query: MY_EVENT_ACCESS, variables: { eventId: 'race' } },
            result: {
              data: {
                myEventAccess: {
                  eventId: 'race',
                  organizationId: null,
                  roles: ['EVENT_DIRECTOR'],
                  permissions: ['event.read'],
                },
              },
            },
          },
        ]}
      >
        <EventStaffSettingsTab
          eventId="race"
          access={access(
            ['event.members.read', 'event.ownership.transfer'],
            ['OWNER']
          )}
        />
      </MockedProvider>
    );

    const trigger = await screen.findByRole('combobox', {
      name: 'Pages.Event.Settings.Staff.Transfer.NewOwner',
    });
    fireEvent.pointerDown(trigger, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
    fireEvent.click(
      await screen.findByRole('option', { name: 'Rudolf Runner' })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Staff.Transfer.Submit',
      })
    );

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(
      'Pages.Event.Settings.Staff.Transfer.ConfirmLeave(Rudolf Runner)'
    );
    expect(transfer).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'Pages.Event.Settings.Staff.Transfer.Submit',
      })
    );
    await waitFor(() => expect(transfer).toHaveBeenCalledOnce());
  });

  it('keeps the former owner as director only when explicitly requested', async () => {
    const transfer = vi.fn(() => ({ data: { transferEventOwnership: true } }));
    render(
      <MockedProvider
        mocks={[
          staffMock,
          organizationsMock,
          {
            request: {
              query: TRANSFER_EVENT_OWNERSHIP,
              variables: {
                eventId: 'race',
                newOwnerUserId: 2,
                keepPreviousOwnerAsDirector: true,
              },
            },
            result: transfer,
          },
        ]}
      >
        <EventStaffSettingsTab
          eventId="race"
          access={access(
            ['event.members.read', 'event.ownership.transfer'],
            ['OWNER']
          )}
        />
      </MockedProvider>
    );
    const trigger = await screen.findByRole('combobox', {
      name: 'Pages.Event.Settings.Staff.Transfer.NewOwner',
    });
    fireEvent.pointerDown(trigger, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
    fireEvent.click(
      await screen.findByRole('option', { name: 'Rudolf Runner' })
    );
    const keep = screen.getByRole('checkbox');
    expect(keep).not.toBeChecked();
    fireEvent.click(keep);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Settings.Staff.Transfer.Submit',
      })
    );
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Transfer.ConfirmKeep(Rudolf Runner)');
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: 'Pages.Event.Settings.Staff.Transfer.Submit',
      })
    );
    await waitFor(() => expect(transfer).toHaveBeenCalledOnce());
  });
});
